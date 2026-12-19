import { AudioEngine } from '../audio/engine.ts';
import { FixedLoop } from '../core/loop.ts';
import { lerpVec3 } from '../core/math.ts';
import { KeyboardMouseInput } from '../input/keyboardMouse.ts';
import { Renderer } from '../render/renderer.ts';
import { LocalSink, createSimFromContent, createTerrain } from '../sim/index.ts';
import { DebugHud } from './debugHud.ts';
import { startFrameDriver } from './frameDriver.ts';
import { isLocked, requestLock } from './pointerLock.ts';
import { createPauseMenu, createStartScreen } from './screens.ts';
import { loadBrowserContent } from './content.ts';
import { showErrorOverlay } from './errorOverlay.ts';

export async function boot(container: HTMLElement): Promise<void> {
  const { registry, errors } = await loadBrowserContent();
  for (const line of registry.overrides) console.info(line);
  if (errors.length > 0) {
    const proceed = await showErrorOverlay(errors, import.meta.env.DEV);
    if (!proceed) return;
  }
  const config = registry.config;
  if (!config) throw new Error('No config.yaml loaded');

  const renderer = new Renderer(container);
  const audio = new AudioEngine();
  const sink = new LocalSink();
  const sim = createSimFromContent(registry, sink);
  for (const region of registry.regions) renderer.addRegion(region, region.id === config.player.region ? sim.world.terrain : createTerrain(region));
  const input = new KeyboardMouseInput(sink, renderer.canvas, (config.player.yaw_deg * Math.PI) / 180);
  // Input is sampled once per tick, right before the tick (fps-independent; one command per tick at most).
  const loop = new FixedLoop({ tickRate: config.sim.rate, maxTicksPerFrame: 5 }, (dt) => {
    input.update();
    sim.tick(dt);
  });
  const hud = new DebugHud();
  input.onKey('F3', () => hud.toggle());
  const EYE_HEIGHT = config.player.eye_height;

  // The sim stays paused behind the start screen until the player enters.
  sink.push({ type: 'setPaused', paused: true });

  const start = createStartScreen();
  const pause = createPauseMenu();
  let entered = false;

  const setRunning = (running: boolean) => {
    input.enabled = running;
    if (!running) input.clearHeld();
    sink.push({ type: 'setPaused', paused: !running });
  };

  const tryEnter = async (screen: typeof start) => {
    // Audio first: resume() must happen inside the click's user activation.
    const audioStarted = audio.start();
    const locked = await requestLock(renderer.canvas);
    await audioStarted.catch((e: unknown) => console.warn('AudioContext resume failed', e));
    if (locked) {
      screen.hide();
      entered = true;
      setRunning(true);
    } else {
      screen.setMessage('Click to resume (the browser refused mouse lock, try again)');
    }
  };

  start.el.addEventListener('click', () => void tryEnter(start));
  pause.el.addEventListener('click', () => void tryEnter(pause));
  document.addEventListener('pointerlockchange', () => {
    if (entered && !isLocked(renderer.canvas)) {
      setRunning(false);
      pause.setMessage('Click to resume');
      pause.show();
    }
  });

  // Dev hook for acceptance checks (audioContext.state, pointer lock) from the console.
  if (import.meta.env.DEV) {
    Object.assign(window, { __woodstick: { sim, sink, audio, renderer, loop, registry, hud } });
  }

  startFrameDriver((dt) => {
    const { alpha } = loop.advance(dt);
    sim.events.drain(); // consumers (HUD, audio, dialogue) arrive in later milestones
    const a = sim.previous.player;
    const b = sim.current.player;
    const pos = lerpVec3(a.pos, b.pos, alpha);
    renderer.camera.position.set(pos.x, pos.y + EYE_HEIGHT, pos.z);
    // Look comes from local mouse state, not the interpolated sim yaw (responsive look).
    renderer.camera.rotation.set(input.pitch, input.yaw, 0);
    renderer.render();
    hud.update(dt, sim);
  });
}
