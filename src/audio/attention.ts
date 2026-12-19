/**
 * Attention focus (plan §0.14): facing a nearby foreground sound (the guitar, a chat)
 * pushes other prominent sounds back, more than the loudness difference alone would, like
 * the ear's own selective attention. Pure functions; the engine smooths and applies them.
 */
import type { V3 } from './listener.ts';

export interface AttentionConfig {
  /** Categories whose sources can hold attention. */
  holders: readonly string[];
  /** Full weight within `near` metres, none beyond `range`. */
  near: number;
  range: number;
  /** Full weight within this angle off the view direction, none beyond `angle_zero_deg`. */
  angle_full_deg: number;
  angle_zero_deg: number;
  /** Smoothing time constant, seconds. */
  tau: number;
  /** Per category: gain change and lowpass at full attention, for sources other than the focus. */
  duck: Readonly<Record<string, { db: number; lpf?: number | undefined }>>;
}

export interface AttentionCandidate {
  id: string;
  category: string;
  pos: V3;
}

export interface AttentionTarget {
  /** 0..1 */
  amount: number;
  focusId: string | null;
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How strongly one source holds attention: proximity × facing, 0..1. */
export function attentionWeight(listener: V3, fwd: V3, pos: V3, cfg: AttentionConfig): number {
  const dx = pos.x - listener.x, dy = pos.y - listener.y, dz = pos.z - listener.z;
  const d = Math.hypot(dx, dy, dz);
  const proximity = 1 - smoothstep(cfg.near, cfg.range, d);
  if (proximity <= 0) return 0;
  if (d < 1e-6) return proximity;
  const fl = Math.hypot(fwd.x, fwd.y, fwd.z) || 1;
  const cos = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / (d * fl);
  const angle = (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
  return proximity * (1 - smoothstep(cfg.angle_full_deg, cfg.angle_zero_deg, angle));
}

/** The source with the strongest hold, and how strong it is. */
export function attentionTarget(listener: V3, fwd: V3, candidates: readonly AttentionCandidate[], cfg: AttentionConfig): AttentionTarget {
  let best: AttentionTarget = { amount: 0, focusId: null };
  for (const c of candidates) {
    if (!cfg.holders.includes(c.category)) continue;
    const w = attentionWeight(listener, fwd, c.pos, cfg);
    if (w > best.amount) best = { amount: w, focusId: c.id };
  }
  return best;
}

/** One-pole smoothing of the attention amount over dt seconds. */
export const smoothAttention = (prev: number, target: number, dt: number, tau: number): number =>
  tau <= 0 ? target : prev + (target - prev) * (1 - Math.exp(-Math.max(0, dt) / tau));

/**
 * Gain change (dB) and lowpass cutoff (Hz) for one source. `amount` is the smoothed
 * attention times the strength (a later focus/defocus item can scale it). The focused
 * source and categories without a duck entry are untouched.
 */
export function attentionOffsets(category: string, isFocus: boolean, amount: number, cfg: AttentionConfig): { db: number; cutoff: number } {
  const duck = cfg.duck[category];
  if (isFocus || !duck || amount <= 0) return { db: 0, cutoff: 20000 };
  return { db: duck.db * amount, cutoff: duck.lpf === undefined ? 20000 : 20000 * (duck.lpf / 20000) ** Math.min(amount, 1) };
}

/**
 * Per-source duck amounts (review M3): each source eases towards its own target (0 for the
 * focus, the attention amount for everyone else), so when focus moves from one source to
 * another, one fades back in while the other fades down, with no step.
 */
export function stepDucks(ducks: Map<string, number>, ids: readonly string[], focusId: string | null, amount: number, dt: number, tau: number): void {
  for (const id of ids) ducks.set(id, smoothAttention(ducks.get(id) ?? 0, id === focusId ? 0 : amount, dt, tau));
}
