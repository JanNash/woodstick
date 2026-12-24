import type { Sim } from '../sim/sim.ts';
import { formatFestivalTime } from '../content/time.ts';
import { dominantPhase, phaseWeights } from '../sim/sun.ts';
import { scaleLabel } from './screens.ts';
import type { AudioDebugRow } from '../audio/engine.ts';

export interface AudioDebug {
  state: string;
  voices: number;
  maxVoices: number;
  rows: AudioDebugRow[];
  attention: number;
  focus: string | null;
  errors: readonly string[];
}

/** Debug HUD (H or F3) (text only), including live audio source rows (plan M4). */
export class DebugHud {
  private readonly el = document.createElement('div');
  private visible = false;
  private fps = 60;
  private speed = 0;
  /** Sums over the current window, and the averages shown from the last one. */
  private window = { seconds: 0, frames: 0, posed: 0, ms: 0 };
  private average = { posed: 0, ms: 0 };

  /** Stage centre in world metres (x, z), for the distance row; undefined = no stage. */
  private readonly stage: { x: number; z: number } | undefined;

  constructor(stage?: { x: number; z: number }) {
    this.stage = stage;
    this.el.className = 'debug-hud';
    this.el.hidden = true;
    document.body.append(this.el);
    window.addEventListener('wheel', (e) => this.scroll(e), { passive: true });
  }

  /**
   * The HUD lets clicks through and the browser sends the wheel to the canvas while it holds
   * the mouse, so scroll by hand: anywhere while looking around, else with the mouse over it.
   */
  private scroll(e: WheelEvent): void {
    if (!this.visible || e.ctrlKey) return;
    if (!document.pointerLockElement) {
      const r = this.el.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    }
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 17 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? this.el.clientHeight : 1;
    this.el.scrollTop += e.deltaY * unit;
  }

  toggle(): void {
    this.visible = !this.visible;
    this.el.hidden = !this.visible;
  }

  update(dt: number, sim: Sim, festivalTime: number, sunElevation: number, audio: () => AudioDebug, figures: { count: number; updated: number; ms: number; calls: number }, stageLine = ''): void {
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    const a = sim.previous.player.pos;
    const b = sim.current.player.pos;
    const tickDt = sim.current.simTime - sim.previous.simTime;
    if (tickDt > 0) this.speed += (Math.hypot(b.x - a.x, b.z - a.z) / tickDt - this.speed) * 0.2;
    else this.speed = 0;
    if (!this.visible) return;
    // Distant figures are posed only on some frames, so single-frame numbers would flicker.
    const w = this.window;
    w.seconds += dt;
    w.frames++;
    w.posed += figures.updated;
    w.ms += figures.ms;
    if (w.seconds >= 0.5) {
      this.average = { posed: w.posed / w.frames, ms: w.ms / w.frames };
      this.window = { seconds: 0, frames: 0, posed: 0, ms: 0 };
    }
    this.el.textContent = [
      `fps    ${this.fps.toFixed(0)}`,
      `pos    x ${b.x.toFixed(1)}  y ${b.y.toFixed(2)}  z ${b.z.toFixed(1)}`,
      `speed  ${this.speed.toFixed(2)} m/s (horizontal)${sim.current.player.speedFactor !== 1 ? `  debug ×${sim.current.player.speedFactor}` : ''}${sim.current.player.flying ? '  FLYING (F lands, E/Q up/down)' : ''}`,
      ...(this.stage ? [`stage  ${Math.hypot(b.x - this.stage.x, b.z - this.stage.z).toFixed(1)} m (horizontal, to the stage centre)`] : []),
      `tick   ${sim.current.tick}${sim.current.paused ? '  (paused)' : ''}`,
      `time   ${formatFestivalTime(festivalTime)}  scale ${scaleLabel(Math.round(sim.current.clock.scale1 * 100) / 100)}`,
      `sun    ${sunElevation.toFixed(1)}°  phase ${dominantPhase(phaseWeights(festivalTime))}`,
      ...(stageLine ? [`act    ${stageLine}`] : []),
      `quests ${Object.entries(sim.current.quests).map(([id, q]) => `${id} ${q.state}${q.state === 'active' ? ` (${q.objective + 1})` : ''}`).join(', ') || 'none'}  items ${sim.current.items.join(', ') || 'none'}`,
      ...npcLines(sim, b),
      `render ${figures.calls} draw calls  figures ${figures.count} (on average ${this.average.posed.toFixed(0)} posed per frame, ${this.average.ms.toFixed(2)} ms)`,
      ...audioLines(audio()),
    ].join('\n');
  }
}

/** Column width for these texts (all rows, not only the visible ones, so columns stay put). */
const widest = (texts: readonly string[]): number => Math.max(0, ...texts.map((t) => t.length));

/** A right-aligned number with its unit, or a dash of the same width. */
const cell = (value: number, unit: string): string =>
  `${(Number.isFinite(value) ? value.toFixed(1) : '—').padStart(6)} ${Number.isFinite(value) ? unit : ' '.repeat(unit.length)}`;

/** The nearest present NPCs: activity, walking or still, distance. */
function npcLines(sim: Sim, p: { x: number; z: number }): string[] {
  const near = sim.current.npcs
    .filter((n) => n.present)
    .map((n) => ({ n, d: Math.hypot(n.pos.x - p.x, n.pos.z - p.z) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 5);
  const absent = sim.current.npcs.length - sim.current.npcs.filter((n) => n.present).length;
  const idWidth = widest(sim.current.npcs.map((n) => n.id));
  return [
    `npcs   ${sim.current.npcs.length - absent} present, ${absent} away; nearest:`,
    ...near.map(({ n, d }) => `  ${n.id.padEnd(idWidth)}  ${n.activity.padEnd(11)} ${n.moving ? 'walking' : 'still  '} ${cell(d, 'm')}`),
  ];
}

function audioLines(a: AudioDebug): string[] {
  const lines = [`audio  ${a.state}  voices ${a.voices}/${a.maxVoices}  attention ${(a.attention * 100).toFixed(0)}%${a.focus ? ` on ${a.focus}` : ''}`];
  const rows = [...a.rows].sort((x, y) => x.distance - y.distance);
  const idWidth = widest(rows.map((r) => r.id));
  const categoryWidth = widest(rows.map((r) => r.category));
  for (const r of rows) {
    const state = !r.loaded ? 'loading' : r.active ? 'ACTIVE' : 'virtual';
    lines.push(`  ${r.id.padEnd(idWidth)}  ${r.category.padEnd(categoryWidth)}  ${cell(r.distance, 'm')}  ${cell(r.gainDb, 'dB')}  lpf ${(r.cutoff / 1000).toFixed(1).padStart(4)}k  ${state}`);
  }
  for (const e of a.errors.slice(-3)) lines.push(`  ! ${e}`);
  return lines;
}
