import { AudioEngine } from '../audio/engine.ts';
import { FixedLoop } from '../core/loop.ts';
import { lerpVec3 } from '../core/math.ts';
import { KeyboardMouseInput } from '../input/keyboardMouse.ts';
import { Renderer } from '../render/renderer.ts';
import { LocalSink, createSimFromContent, createTerrain, festivalTimeAt } from '../sim/index.ts';
import { Environment } from '../render/environment.ts';
import * as THREE from 'three';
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
  const env = new Environment(renderer.scene, config);
  const hud = new DebugHud();
  input.onKey('F3', () => hud.toggle());

  // Clock debug keys (plan M3), dev builds only; players use the time slider.
  // All go through commands; only the sim changes the clock.
  const currentScale = () => sim.current.clock.scale1;
  let scaleBeforePause = config.clock.scale;
  const setScale = (scale: number, ramp = 0.4) => sink.push({ type: 'setTimeScale', scale, rampSeconds: ramp });
  if (import.meta.env.DEV) {
    input.onKey('KeyT', () => sink.push({ type: 'jumpTime', seconds: 3600 }));
    input.onKey('BracketRight', () => setScale(Math.min(config.clock.max_scale, Math.max(1, currentScale() * 2))));
    // Halving stops at 1/8 real time; one more press pauses the clock.
    input.onKey('BracketLeft', () => setScale(currentScale() / 2 < 0.125 ? 0 : currentScale() / 2));
    input.onKey('KeyP', () => {
      if (currentScale() > 0) {
        scaleBeforePause = currentScale();
        setScale(0, 0.3);
      } else setScale(scaleBeforePause || 1, 0.3);
    });
  }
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
  pause.resumeButton.addEventListener('click', () => void tryEnter(pause));
  pause.onTimeScale((scale) => setScale(scale, 0.5));
  document.addEventListener('pointerlockchange', () => {
    if (entered && !isLocked(renderer.canvas)) {
      setRunning(false);
      pause.setMessage('Click Resume to continue');
      pause.setTimeScale(currentScale());
      pause.show();
    }
  });

  // Dev hook for acceptance checks (audioContext.state, pointer lock) from the console.
  if (import.meta.env.DEV) {
    Object.assign(window, { __woodstick: { sim, sink, input, audio, renderer, loop, registry, hud, env } });
  }

  const focus = new THREE.Vector3();
  startFrameDriver((dt) => {
    const { alpha } = loop.advance(dt);
    sim.events.drain(); // consumers (HUD, audio, dialogue) arrive in later milestones
    const a = sim.previous.player;
    const b = sim.current.player;
    const pos = lerpVec3(a.pos, b.pos, alpha);
    renderer.camera.position.set(pos.x, pos.y + EYE_HEIGHT, pos.z);
    // Look comes from local mouse state, not the interpolated sim yaw (responsive look).
    renderer.camera.rotation.set(input.pitch, input.yaw, 0);
    // Festival time at the interpolated sim time (smooth between ticks).
    const simTime = sim.previous.simTime + (sim.current.simTime - sim.previous.simTime) * alpha;
    const festivalTime = festivalTimeAt(sim.current.clock, Math.max(simTime, sim.current.clock.simTime));
    focus.set(pos.x, pos.y, pos.z);
    env.update(festivalTime, renderer.three, renderer.camera, focus);
    renderer.render();
    hud.update(dt, sim, festivalTime, env.sunElevation);
  });
}
