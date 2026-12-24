import { AudioEngine } from '../audio/engine.ts';
import { FixedLoop } from '../core/loop.ts';
import { lerpVec3 } from '../core/math.ts';
import { KeyboardMouseInput } from '../input/keyboardMouse.ts';
import { Renderer } from '../render/renderer.ts';
import { LocalSink, SEATED, createSimFromContent, createTerrain, festivalTimeAt } from '../sim/index.ts';
import { Environment } from '../render/environment.ts';
import { installKeyHelp } from './keyHelp.ts';
import { formatFestivalTime } from '../content/time.ts';
import { FigureRenderer, type FigureState } from '../render/figures/figureRenderer.ts';
import * as THREE from 'three';
import { DebugHud } from './debugHud.ts';
import { startFrameDriver } from './frameDriver.ts';
import { isLocked, requestLock } from './pointerLock.ts';
import { creditGroups } from './credits.ts';
import { createPauseMenu, createStartScreen, type Screen } from './screens.ts';
import { ChecklistPanel } from './checklistPanel.ts';
import { patchFogIn } from '../render/fog.ts';
import { Fires } from '../render/fires.ts';
import { Conversation } from './conversation.ts';
import { FogCards } from '../render/fogCards.ts';
import { StageLights } from '../render/stage/lights.ts';
import { parseFestivalTime } from '../content/time.ts';
import { currentMilestone, parseChecks, resolveGoPlace, type GoWorld } from './checks.ts';
import { nextStageBoundary, prevStageBoundary, type ActDef } from '../sim/systems/lineup.ts';
import { loadBrowserContent } from './content.ts';
import { StageView } from './stage.ts';
import { VOLUME_BUSES, type VolumeBus } from '../audio/engine.ts';
import { isOutputMode } from '../audio/spatializers/index.ts';
import { phaseWeights } from '../sim/sun.ts';
import { buildBedDefs, buildSourceDefs, resolveAudio, type NpcAudioView } from './audioSources.ts';
import { Fades } from '../audio/fades.ts';
import { Cheats } from './cheats.ts';
import { QuestToasts } from './questToasts.ts';
import { SaveStore, OTHER_VERSION } from './saves.ts';
import { ItemView } from '../render/items.ts';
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
  // Development features: always on in dev builds, unlocked by the cheat code in the live game.
  const cheats = new Cheats(import.meta.env.DEV, localStorage);
  const sim = createSimFromContent(registry, sink);
  cheats.whenUnlocked(() => sim.enableDebug());
  // The saved game (M9b) is loaded at once, so its place shows behind the start screen.
  const saves = new SaveStore(localStorage, registry.packs);
  const newGame = sim.save();
  const saved = saves.load();
  let saveProblem = saved.kind === 'unfit' ? saved.message : null;
  if (saved.kind === 'ok') {
    const problem = sim.restore(saved.state);
    if (problem) {
      console.warn(`The saved game doesn't fit: ${problem}`);
      saveProblem = OTHER_VERSION;
    }
  }
  const terrains = new Map(registry.regions.map((r) => [r.id, r.id === config.player.region ? sim.world.terrain : createTerrain(r)]));
  for (const region of registry.regions) renderer.addRegion(region, terrains.get(region.id)!);
  const fires = new Fires(registry.regions, (id) => terrains.get(id)!);
  renderer.scene.add(fires.group);
  const fogCards = new FogCards(
    registry.regions.flatMap((r) => r.areas.map((a) => ({ x: r.origin.x + a.center.x, z: r.origin.z + a.center.z, radius: a.radius }))),
    (x, z) => terrains.get(config.player.region)!.heightAt(x, z),
  );
  renderer.scene.add(fogCards.group);
  // Quest items lying around (M9) and the messages about them.
  const items = new ItemView(registry.quests, registry.items);
  renderer.scene.add(items.group);
  const toasts = new QuestToasts(registry);
  const input = new KeyboardMouseInput(sink, renderer.canvas, sim.current.player.yaw);
  input.pitch = sim.current.player.pitch;
  // Input is sampled once per tick, right before the tick (fps-independent; one command per tick at most).
  const loop = new FixedLoop({ tickRate: config.sim.rate, maxTicksPerFrame: 5 }, (dt) => {
    input.update();
    sim.tick(dt);
  });
  const env = new Environment(renderer.scene, config);
  const post = renderer.enablePost(config.atmosphere);
  // Aerial-perspective fog on every material in the scene (patched once, on the first frame).
  let fogPatched = false;
  // Festival clock, always on screen.
  const clockHud = document.createElement('div');
  clockHud.className = 'clock-hud';
  document.body.appendChild(clockHud);
  // Cheat: keep the daylight on (Y toggles, kept across reloads; on by default in dev builds).
  const ALWAYS_DAY_KEY = 'woodstick.alwaysDay';
  let alwaysDay = false;
  cheats.whenUnlocked(() => {
    const stored = localStorage.getItem(ALWAYS_DAY_KEY);
    alwaysDay = stored === null ? import.meta.env.DEV : stored !== '0';
  });
  // Stage lights (M7): follow spots from the towers, light cones and bulbs, following the lineup.
  let stageLights: StageLights | null = null;
  {
    const r = registry.regions.find((x) => x.props.some((p) => p.kind === 'stage'));
    const st = r?.props.find((p) => p.kind === 'stage');
    if (r && st && 'box' in st.shape) {
      const x = r.origin.x + st.at.x, z = r.origin.z + st.at.z;
      const b = st.shape.box;
      const t = terrains.get(r.id)!;
      const lamps = r.stage_lights.flatMap((l) => {
        const p = r.props.find((q) => q.id === l.prop);
        if (!p) return [];
        const lx = r.origin.x + p.at.x, lz = r.origin.z + p.at.z;
        return [new THREE.Vector3(lx, t.heightAt(lx, lz) + l.height, lz)];
      });
      stageLights = new StageLights(x, t.heightAt(x, z), z, b.h, b.w, b.d, (st.rot_deg * Math.PI) / 180, lamps);
      stageLights.aim(env.lighting.spots);
      renderer.scene.add(stageLights.group);
    }
  }

  // Audio (plan M4): sources from content; the context starts on the first click.
  let festivalTime = sim.festivalTime;
  audio.configure(config.audio, (id) => resolveAudio(registry, id));
  // An NPC's own sound (Sunny's guitar) plays while it sits doing its thing; a group's
  // chatter while anyone sits at the fire.
  const npcAudio: NpcAudioView = {
    soundPosition: (id) => {
      const n = sim.current.npcs.find((x) => x.id === id);
      return n?.present && !n.moving && SEATED.has(n.activity) ? n.pos : null;
    },
    occupied: (prop) => sim.current.npcs.some((n) => n.present && !n.moving && n.place === prop && SEATED.has(n.activity)),
  };
  const fades = new Fades(2);
  const stage = new StageView(registry);
  stage.update(0, sim.current.stage);
  // Day and night in the air (M10): the beds and the crickets follow the festival clock.
  let daylight = phaseWeights(festivalTime);
  for (const def of buildSourceDefs(registry, config, (r) => terrains.get(r.id)!, npcAudio, stage.mix, fades, () => daylight)) audio.addSource(def);
  for (const def of buildBedDefs(registry, config, () => daylight)) audio.addBed(def);

  // Stick figures (plan M5): one per NPC, plus room for the 200-figure perf check (B).
  const DEBUG_EXTRA = 200;
  const bandSize = [...stage.acts.values()].reduce((n, a) => n + a.band.length, 0);
  const figures = new FigureRenderer(registry.npcs.length + bandSize + DEBUG_EXTRA);
  renderer.scene.add(figures.group);
  for (const npc of registry.npcs) {
    figures.add({
      id: npc.id,
      look: npc.look,
      bpm: npc.bpm,
      // Strum in time with the guitar as heard (beats since the loop's epoch); everyone
      // else (dancers) moves to the act on stage.
      beat: npc.audio !== undefined && npc.bpm !== undefined ? () => {
        const t = audio.heardTime(`npc/${npc.id}`);
        return t === null ? null : (t * npc.bpm!) / 60;
      } : () => stage.beatNow(sim.current.stage),
    });
  }
  const npcCount = registry.npcs.length;
  // Band figures of every act follow the NPCs (plan M6).
  stage.build({ scene: renderer.scene, figures, terrainFor: (r) => terrains.get(r.id)!, heardTime: (id) => audio.heardTime(id) });
  const bandEnd = npcCount + stage.bandFigures;
  const hidden: FigureState = { present: false, x: 0, y: 0, z: 0, yaw: 0, activity: 'none' };
  let frameAlpha = 1;
  const bandState: FigureState = { ...hidden };
  let extras: FigureState[] = [];
  const figureState = (i: number): FigureState => {
    if (i >= bandEnd) return extras[i - bandEnd] ?? hidden;
    if (i >= npcCount) return stage.figureState(i - npcCount, sim.current.stage, bandState);
    // Interpolated between the last two sim snapshots (the sim ticks at 30 Hz).
    const a = sim.previous.npcs[i]!, n = sim.current.npcs[i]!;
    const k = a.present ? frameAlpha : 1;
    const dyaw = Math.atan2(Math.sin(n.yaw - a.yaw), Math.cos(n.yaw - a.yaw));
    return {
      present: n.present,
      x: a.pos.x + (n.pos.x - a.pos.x) * k,
      y: a.pos.y + (n.pos.y - a.pos.y) * k,
      z: a.pos.z + (n.pos.z - a.pos.z) * k,
      yaw: a.yaw + dyaw * k,
      activity: n.moving ? 'walk' : n.activity,
      walked: a.walked + (n.walked - a.walked) * k,
    };
  };
  cheats.whenUnlocked(() => {
    const HAIR = ['none', 'short', 'long', 'afro'] as const;
    const PROPS = ['none', 'hat', 'cup', 'guitar'] as const;
    const ACTS = ['talk', 'sit', 'idle', 'strum'] as const;
    // B: toggle 200 figures in a grid around the player (perf check, plan M5 AC).
    input.onKey('KeyB', () => {
      if (extras.length) { extras = []; return; }
      // Created on first use, so normal play doesn't draw 200 empty slots.
      if (figures.count === bandEnd) {
        for (let k = 0; k < DEBUG_EXTRA; k++) {
          figures.add({ id: `debug_${k}`, look: { height: 1.5 + ((k * 37) % 50) / 100, build: ((k * 53) % 100) / 100, hair: HAIR[k % 4]!, tint: `#${(((k * 2654435761) >>> 8) & 0xffffff).toString(16).padStart(6, '0')}`, prop: PROPS[(k >> 2) % 4]! }, bpm: 92 });
        }
      }
      const p = sim.current.player.pos;
      extras = Array.from({ length: DEBUG_EXTRA }, (_, k) => {
        const x = p.x + ((k % 20) - 9.5) * 2.2;
        const z = p.z - 4 - Math.floor(k / 20) * 2.2;
        return { present: true, x, y: terrains.get(config.player.region)!.heightAt(x, z), z, yaw: (k * 0.7) % (2 * Math.PI), activity: ACTS[k % 4]! };
      });
    });
  });
  const rimColor = new THREE.Color();

  const VOLUME_KEY = 'woodstick.volume';
  const storedVolume = Number(localStorage.getItem(VOLUME_KEY) ?? '0.8');
  audio.setVolume(Number.isFinite(storedVolume) ? storedVolume : 0.8);
  audio.setPaused(true);
  const playerRegion = registry.regions.find((r) => r.id === config.player.region);
  const stageProp = playerRegion?.props.find((p) => p.kind === 'stage');
  const hud = new DebugHud(playerRegion && stageProp ? { x: playerRegion.origin.x + stageProp.at.x, z: playerRegion.origin.z + stageProp.at.z } : undefined);
  // H (or F3) toggles the debug HUD, C the checklist (cheat): anywhere after entering, also in
  // the pause menu (input.onKey only fires while playing).
  const keyHelp = installKeyHelp();
  cheats.whenUnlocked(() => keyHelp.showCheats());
  let toggleChecklist: (() => void) | null = null;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F3') e.preventDefault(); // "find" in Firefox
    if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'KeyH' || e.code === 'F3') hud.toggle();
    else if (e.code === 'KeyC') toggleChecklist?.();
  });
  const actDefs: ActDef[] = [...stage.acts.values()].map((a) => ({ id: a.id, from: parseFestivalTime(a.from), to: parseFestivalTime(a.to) }));
  const stageLine = (): string => {
    const st = sim.current.stage;
    const next = nextStageBoundary(actDefs, sim.festivalTime);
    const left = next === null ? '' : `, ${Math.round((next - sim.festivalTime) / 60)} min left`;
    if (st.phase === 'act' && st.act) return `${registry.actName(st.act)} on stage${left}`;
    if (st.phase === 'changeover' && st.act) return `changeover, ${registry.actName(st.act)} next${left}`;
    return 'closed';
  };
  // M mutes/unmutes everything (kept across reloads); the volume setting is untouched.
  const MUTE_KEY = 'woodstick.muted';
  audio.setMuted(localStorage.getItem(MUTE_KEY) === '1');
  // A badge in the corner while muted, visible in play and on every screen.
  const muteBadge = document.createElement('div');
  muteBadge.className = 'mute-badge';
  muteBadge.textContent = '🔇 Muted · M';
  document.body.appendChild(muteBadge);
  const showMute = () => (muteBadge.hidden = !audio.isMuted);
  showMute();
  // M mutes anywhere, also on the start screen and in the pause menu (input.onKey only
  // fires while playing).
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    audio.setMuted(!audio.isMuted);
    localStorage.setItem(MUTE_KEY, audio.isMuted ? '1' : '0');
    showMute();
  });

  // Clock and movement cheats (plan M3); players use the time slider.
  // All go through commands; only the sim changes the clock.
  const currentScale = () => sim.current.clock.scale1;
  let scaleBeforePause = config.clock.scale;
  const setScale = (scale: number, ramp = 0.4) => sink.push({ type: 'setTimeScale', scale, rampSeconds: ramp });
  cheats.whenUnlocked(() => {
    // T: +1 h, Shift+T: −1 h.
    input.onKey('KeyT', (e) => sink.push({ type: 'jumpTime', seconds: e.shiftKey ? -3600 : 3600 }));
    // N: to the next act start or end (1 s past it); Shift+N: to the previous one.
    input.onKey('KeyN', (e) => {
      const b = e.shiftKey ? prevStageBoundary(actDefs, sim.festivalTime) : nextStageBoundary(actDefs, sim.festivalTime);
      if (b !== null) sink.push({ type: 'jumpTime', seconds: b + 1 - sim.festivalTime });
    });
    input.onKey('BracketRight', () => setScale(Math.min(config.clock.max_scale, Math.max(1, currentScale() * 2))));
    // Halving stops at 1/8 real time; one more press pauses the clock.
    input.onKey('BracketLeft', () => setScale(currentScale() / 2 < 0.125 ? 0 : currentScale() / 2));
    // G: 10× walking/running speed for getting around while debugging.
    input.onKey('KeyG', () => sink.push({ type: 'debugSpeed', factor: sim.current.player.speedFactor === 1 ? 10 : 1 }));
    input.onKey('KeyY', () => {
      alwaysDay = !alwaysDay;
      localStorage.setItem(ALWAYS_DAY_KEY, alwaysDay ? '1' : '0');
    });
    // F: fly mode (E/Space up, Q down, through everything); F again lands.
    input.onKey('KeyF', () => sink.push({ type: 'debugFly', on: !sim.current.player.flying }));
    // R: back to the start time at the default speed.
    input.onKey('KeyR', () => {
      sink.push({ type: 'jumpTime', seconds: parseFestivalTime(config.clock.start) - sim.festivalTime });
      setScale(config.clock.scale, 0);
    });
    input.onKey('KeyO', () => {
      if (currentScale() > 0) {
        scaleBeforePause = currentScale();
        setScale(0, 0.3);
      } else setScale(scaleBeforePause || 1, 0.3);
    });
  });
  const EYE_HEIGHT = config.player.eye_height;

  // The sim stays paused behind the start screen until the player enters.
  sink.push({ type: 'setPaused', paused: true });

  let conversation: Conversation | null = null;
  const credits = creditGroups(registry);
  const start = createStartScreen(credits);
  const pause = createPauseMenu(credits);
  // Dev builds are always unlocked, so there is nothing to turn off.
  cheats.whenUnlocked(() => pause.showCheatsOn(import.meta.env.DEV ? null : () => {
    cheats.forget();
    location.reload();
  }));
  pause.onCheatCode((code) => cheats.enter(code));
  let entered = false;

  const setRunning = (running: boolean) => {
    input.enabled = running;
    if (!running) input.clearHeld();
    sink.push({ type: 'setPaused', paused: !running });
    audio.setPaused(!running);
  };

  const tryEnter = async (screen: Screen) => {
    // Audio first: resume() must happen inside the click's user activation.
    const audioStarted = audio.start();
    const locked = await requestLock(renderer.canvas);
    await audioStarted.catch((e: unknown) => console.warn('AudioContext resume failed', e));
    if (locked) {
      screen.hide();
      entered = true;
      // A conversation that ended behind the pause menu may have marked the mouse free.
      mouseFree = false;
      freeBadge.hidden = true;
      setRunning(true);
      // Back into a conversation: the mouse stays free for the replies.
      if (conversation?.active) document.exitPointerLock();
    } else {
      screen.setMessage('Click to resume (the browser refused mouse lock, try again)');
    }
  };

  pause.resumeButton.addEventListener('click', () => void tryEnter(pause));
  // The time slider's setting survives reloads (owner request, 2026-12-19).
  const TIME_KEY = 'woodstick.timeScale';
  const applyStoredScale = () => {
    const stored = localStorage.getItem(TIME_KEY);
    const scale = Number(stored);
    if (stored !== null && Number.isFinite(scale) && scale >= 0 && scale <= config.clock.max_scale) setScale(scale, 0);
  };
  applyStoredScale();
  // Continue or start over (M9b). Both load their state again, in case the browser refused
  // the mouse and the player then picks the other one.
  if (saved.kind === 'ok' && saveProblem === null) {
    const play = (state: typeof newGame) => {
      sim.restore(state); // fits: it was restored at boot, or comes from this sim
      input.yaw = state.player.yaw;
      input.pitch = state.player.pitch;
      applyStoredScale();
      void tryEnter(start);
    };
    start.offerSave(formatFestivalTime(sim.festivalTime), () => play(saved.state), () => play(newGame));
  } else {
    if (saveProblem) start.setNotice(`${saveProblem} A new game will replace it.`);
    start.el.addEventListener('click', () => void tryEnter(start));
  }
  // Save every few seconds while playing, and whenever the player pauses or leaves the page.
  // Not before entering: until then the old save stays as it is.
  const SAVE_EVERY_MS = 5000;
  const save = () => {
    if (entered) saves.write(sim.save());
  };
  setInterval(() => {
    if (input.enabled) save();
  }, SAVE_EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
  window.addEventListener('pagehide', save);
  pause.onTimeScale((scale) => {
    setScale(scale, 0.5);
    localStorage.setItem(TIME_KEY, String(scale));
  });
  pause.setVolume(audio.volumeLevel);
  pause.onVolume((v) => {
    audio.setVolume(v);
    localStorage.setItem(VOLUME_KEY, String(v));
  });
  // Sound settings (M10): output mode and a volume per kind of sound, kept across reloads.
  const OUTPUT_KEY = 'woodstick.output';
  const storedOutput = localStorage.getItem(OUTPUT_KEY);
  if (isOutputMode(storedOutput)) audio.setOutputMode(storedOutput);
  const busKey = (bus: string) => `woodstick.volume.${bus}`;
  for (const bus of VOLUME_BUSES) {
    const stored = localStorage.getItem(busKey(bus));
    if (stored !== null && Number.isFinite(Number(stored))) audio.setBusVolume(bus, Number(stored));
  }
  const BUS_LABELS: Record<VolumeBus, string> = { stage: 'Stage', music: 'Campfire music', voices: 'Voices', ambience: 'Surroundings' };
  const showSound = () => {
    const surround = audio.surroundAvailable;
    pause.showSound({
      modes: [
        { value: 'headphones', label: 'Headphones', hint: 'Turn off spatial audio in your system or headphones, or the effect is applied twice.' },
        { value: 'speakers', label: 'Stereo speakers', hint: 'Two speakers can\'t place sounds behind you.' },
        ...(surround === null ? [] : [{ value: 'surround', label: `Surround ${surround === 8 ? '7.1' : '5.1'} (experimental)`, hint: 'Check with the test below that every side is right.' }]),
      ],
      mode: () => audio.outputMode,
      notice: audio.surroundMissing ? 'Surround isn\'t available on this device, so this uses stereo speakers.' : null,
      setMode: (value) => {
        if (!isOutputMode(value)) return;
        audio.setOutputMode(value);
        localStorage.setItem(OUTPUT_KEY, value);
      },
      buses: VOLUME_BUSES.map((id) => ({ id, label: BUS_LABELS[id] })),
      busVolume: (id) => audio.busVolume(id as VolumeBus),
      setBusVolume: (id, v) => {
        audio.setBusVolume(id as VolumeBus, v);
        localStorage.setItem(busKey(id), String(v));
      },
      testTone: (onStep) => audio.testTone(onStep),
    });
  };
  const showPause = () => {
    showSound();
    mouseFree = false;
    freeBadge.hidden = true;
    setRunning(false);
    pause.setMessage('Click Resume or press P to continue');
    pause.setTimeScale(currentScale());
    pause.show();
    save();
  };
  document.addEventListener('pointerlockchange', () => {
    if (!entered || isLocked(renderer.canvas)) return;
    // Free for the replies, or Esc during the goodbye; close() shows the badge if it stays free.
    if (conversation?.active) mouseFree = true;
    else if (mouseFree) freeBadge.hidden = false;
    else showPause();
  });
  // P pauses and resumes (owner request: Esc twice also leaves full screen). L frees the
  // mouse without pausing, e.g. to tick the checklist; L again or a click looks around
  // again. Both are real key presses, so the browser allows taking the mouse back.
  let mouseFree = false;
  const freeBadge = document.createElement('div');
  freeBadge.className = 'free-badge';
  freeBadge.textContent = 'Mouse free · L or click to look';
  freeBadge.hidden = true;
  document.body.appendChild(freeBadge);
  const lookAgain = async () => {
    if (await requestLock(renderer.canvas)) {
      mouseFree = false;
      freeBadge.hidden = true;
    }
  };
  window.addEventListener('keydown', (e) => {
    if (e.repeat || !entered || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'KeyP') {
      if (!pause.el.hidden) void tryEnter(pause);
      else if (isLocked(renderer.canvas)) document.exitPointerLock();
      else showPause(); // mouse already free
    } else if (e.code === 'KeyL' && pause.el.hidden) {
      if (isLocked(renderer.canvas)) {
        mouseFree = true;
        document.exitPointerLock();
      } else void lookAgain();
    }
  });
  renderer.canvas.addEventListener('click', () => {
    if (mouseFree && pause.el.hidden && !conversation?.active) void lookAgain();
  });

  // Talking to NPCs (plan M8): E at the prompt, replies with 1–4 or the mouse.
  conversation = new Conversation({
    sink,
    registry,
    snapshot: () => sim.current,
    releaseMouse: () => {
      if (isLocked(renderer.canvas)) document.exitPointerLock();
    },
    lookAgain: () => {
      // Free until the lock is back (the browser may refuse it).
      mouseFree = true;
      freeBadge.hidden = false;
      void lookAgain();
    },
    mouseReleased: () => {
      if (isLocked(renderer.canvas)) return;
      mouseFree = true;
      freeBadge.hidden = !pause.el.hidden;
    },
    paused: () => !pause.el.hidden,
    setAudioFocus: (npc) => audio.setConversation(npc),
    look: input,
    eyeHeight: EYE_HEIGHT,
  });
  input.onKey('KeyE', () => {
    if (!sim.current.player.flying) conversation?.interact();
  });

  // Checklist (C), read from docs/AUDIO-TESTS.md; its own chunk, loaded only once unlocked.
  const loadChecklist = async () => {
    const { default: checksDoc } = await import('../../docs/AUDIO-TESTS.md?raw');
    const goWorld: GoWorld = {
      prop: (id) => {
        for (const r of registry.regions) {
          const p = r.props.find((x) => x.id === id);
          if (p) return { x: r.origin.x + p.at.x, z: r.origin.z + p.at.z };
        }
        return undefined;
      },
      area: (id) => {
        for (const r of registry.regions) {
          const a = r.areas.find((x) => x.id === id);
          if (a) return { x: r.origin.x + a.center.x, z: r.origin.z + a.center.z };
        }
        return undefined;
      },
      stage: playerRegion && stageProp ? { x: playerRegion.origin.x + stageProp.at.x, z: playerRegion.origin.z + stageProp.at.z } : null,
    };
    const panel = new ChecklistPanel(parseChecks(checksDoc), (check) => {
      if (check.go?.time) {
        sink.push({ type: 'jumpTime', seconds: parseFestivalTime(check.go.time) - sim.festivalTime });
        // Checks are written for the default speed (NPCs appear rather than walk when fast).
        setScale(config.clock.scale, 0);
        localStorage.setItem(TIME_KEY, String(config.clock.scale));
      }
      const at = check.go?.place ? resolveGoPlace(check.go.place, goWorld, check.go.face ?? null) : null;
      if (at) {
        sink.push({ type: 'teleport', ...at });
        input.yaw = at.yaw;
        input.pitch = 0;
      }
      if (!pause.el.hidden) void tryEnter(pause);
      else if (mouseFree) void lookAgain();
    }, currentMilestone(checksDoc));
    toggleChecklist = () => panel.toggle();
  };
  cheats.whenUnlocked(() => void loadChecklist().catch((e: unknown) => console.warn('Checklist failed to load', e)));

  // Dev hook for acceptance checks (audioContext.state, pointer lock) from the console.
  if (import.meta.env.DEV) {
    Object.assign(window, { __woodstick: { sim, sink, input, audio, renderer, loop, registry, hud, env, conversation } });
  }

  const focus = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const up = new THREE.Vector3();
  const audioDebug = () => ({ state: `${audio.ctx?.state ?? 'not started'}${audio.isMuted ? '  MUTED (M)' : ''}  ${audio.outputMode}`, voices: audio.activeVoices, maxVoices: config.audio.max_voices, rows: audio.debugRows(), errors: audio.errors, attention: audio.attention * audio.attentionStrength, focus: audio.attentionFocus });
  startFrameDriver((dt) => {
    const { alpha } = loop.advance(dt);
    frameAlpha = alpha;
    for (const e of sim.events.drain()) {
      conversation?.handle(e);
      toasts.handle(e);
    }
    const a = sim.previous.player;
    const b = sim.current.player;
    const pos = lerpVec3(a.pos, b.pos, alpha);
    renderer.camera.position.set(pos.x, pos.y + EYE_HEIGHT, pos.z);
    // Look comes from local mouse state, not the interpolated sim yaw (responsive look).
    renderer.camera.rotation.set(input.pitch, input.yaw, 0);
    // Festival time at the interpolated sim time (smooth between ticks).
    const simTime = sim.previous.simTime + (sim.current.simTime - sim.previous.simTime) * alpha;
    festivalTime = festivalTimeAt(sim.current.clock, Math.max(simTime, sim.current.clock.simTime));
    focus.set(pos.x, pos.y, pos.z);
    // "Always day" (Y): light the world as at 13:00 of the current day; the clock runs on.
    const lightTime = alwaysDay ? Math.floor(festivalTime / 86400) * 86400 + 13 * 3600 : festivalTime;
    env.update(lightTime, renderer.three, renderer.camera, focus);
    const sc = sim.current.clock.scale1;
    const speed = sc === 0 ? '  ⏸ stopped (O)' : sc !== config.clock.scale ? `  ×${Math.round(sc * 100) / 100}` : '';
    const clockText = formatFestivalTime(festivalTime) + speed + (alwaysDay ? '  ☀ always day (Y)' : '');
    if (clockText !== clockHud.textContent) clockHud.textContent = clockText;
    // The listener follows the camera every frame.
    renderer.camera.updateMatrixWorld();
    renderer.camera.getWorldDirection(fwd);
    up.set(0, 1, 0).applyQuaternion(renderer.camera.quaternion);
    conversation?.update(dt, renderer.camera.position, fwd, input.enabled && pause.el.hidden && !b.flying);
    daylight = phaseWeights(festivalTime);
    stage.update(dt, sim.current.stage);
    fades.tick(dt);
    // G (10x debug speed): cap Doppler at about ±1.5 % (owner: 126 km/h Doppler is too much).
    audio.dopplerLimit = sim.current.player.speedFactor > 1 ? 0.015 : null;
    audio.update(renderer.camera.position, fwd, up);
    rimColor.copy(env.lighting.directional.color).multiplyScalar(Math.min(1.5, env.lighting.directional.intensity) * 0.35);
    figures.setRim(rimColor);
    figures.update(performance.now() / 1000, figureState, renderer.camera.position);
    if (env.palette) {
      post.update(env.palette);
      fogCards.update(performance.now() / 1000, env.sunElevation, env.palette.fogColor, env.palette.sunColor);
    }
    stageLights?.update(dt, performance.now() / 1000, sim.current.stage, 1 - THREE.MathUtils.smoothstep(env.sunElevation, -8, 4), env.lighting.spots);
    items.update(performance.now() / 1000, sim.current.pickups, renderer.camera.position);
    fires.update(performance.now() / 1000, renderer.camera.position, env.lighting.points, 1 - THREE.MathUtils.smoothstep(env.sunElevation, -6, 6));
    if (!fogPatched) {
      patchFogIn(renderer.scene);
      fogPatched = true;
    }
    renderer.render(dt);
    hud.update(dt, sim, festivalTime, env.sunElevation, audioDebug, { count: sim.current.npcs.filter((n) => n.present).length + stage.bandOnStage(sim.current.stage) + extras.length, updated: figures.updatedLastFrame, ms: figures.lastUpdateMs, calls: renderer.three.info.render.calls }, stageLine());
  });
}
