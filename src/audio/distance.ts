/**
 * Distance gain, air absorption and reverb send per category (plan §3.3). Pure functions:
 * the PannerNode only handles direction (rolloffFactor 0), so loudness is identical in
 * every output mode and these curves are unit-tested.
 */
export interface CategoryCurve {
  /** Distance (m) up to which the gain is 1. */
  ref: number;
  rolloff: number;
  /** Beyond this the source is virtualized (§3.7). */
  max_distance: number;
  /** Floor in dB; omit = no floor. */
  min_gain_db?: number | undefined;
  /** Air absorption scale (m); omit = no air filter. */
  air_scale?: number | undefined;
  min_cutoff?: number | undefined;
  /** Reverb send at 0 m and at max_distance (linear in between). */
  reverb_send: readonly [number, number];
  /** Sound travels at 343 m/s; on unless false (plan §0.15). */
  propagation?: boolean | undefined;
}

export const MAX_CUTOFF = 20000;
export const SPEED_OF_SOUND = 343;

export const dbToGain = (db: number): number => 10 ** (db / 20);
export const gainToDb = (g: number): number => (g <= 0 ? -Infinity : 20 * Math.log10(g));

/** g(d) = ref / (ref + rolloff · max(d − ref, 0)), clamped to ≥ minGain. */
export function distanceGain(d: number, c: CategoryCurve): number {
  const g = c.ref / (c.ref + c.rolloff * Math.max(d - c.ref, 0));
  return c.min_gain_db === undefined ? g : Math.max(g, dbToGain(c.min_gain_db));
}

/** cutoff(d) = clamp(20000 / (1 + d / airScale), minCutoff, 20000); 20 kHz when the category has no air filter. */
export function airCutoff(d: number, c: CategoryCurve): number {
  if (c.air_scale === undefined) return MAX_CUTOFF;
  const f = MAX_CUTOFF / (1 + Math.max(d, 0) / c.air_scale);
  return Math.min(MAX_CUTOFF, Math.max(c.min_cutoff ?? 20, f));
}

export function reverbSend(d: number, c: CategoryCurve): number {
  const t = Math.min(1, Math.max(0, d / c.max_distance));
  return c.reverb_send[0] + (c.reverb_send[1] - c.reverb_send[0]) * t;
}

export const propagationDelay = (d: number, c: CategoryCurve): number => (c.propagation === false ? 0 : Math.max(d, 0) / SPEED_OF_SOUND);

/**
 * Clock-anchored loop offset (§3.7): where in the loop a source "would be" at `time`, so a
 * re-activated source resumes in step (and all clients hear the same bar in multiplayer).
 * Returns a buffer offset in seconds, within [loopStart, loopEnd).
 */
export function loopOffset(time: number, epoch: number, loopStart: number, loopEnd: number): number {
  const len = loopEnd - loopStart;
  if (len <= 0) return loopStart;
  const t = (time - epoch) % len;
  return loopStart + (t < 0 ? t + len : t);
}

/**
 * Lowpass Q for the air filter. Web Audio reads lowpass Q in dB: −3.0103 dB is Q 0.7071
 * (Butterworth), flat with −3 dB at the cutoff, so airCutoff() is the −3 dB point (review A2).
 */
export const AIR_Q_DB = -3.0103;

/** A propagation-delay change bigger than this in one frame is a jump (teleport), not motion. */
export const DELAY_SNAP_S = 0.02;
/**
 * Limits how fast the propagation delay may change (seconds of delay per second), which caps the
 * Doppler pitch shift at about ±maxRate. Used only at debug speeds (G), where true Doppler at
 * 35 m/s is a 10 % bend; arrival times catch up once the player slows down.
 */
export function limitDelayRate(prev: number, target: number, dt: number, maxRate: number): number {
  const step = maxRate * Math.max(dt, 0);
  return prev + Math.min(step, Math.max(-step, target - prev));
}
export const delayChange = (prev: number, next: number): 'smooth' | 'snap' => (Math.abs(next - prev) > DELAY_SNAP_S ? 'snap' : 'smooth');

/**
 * Loop epoch for a source (§3.7): deterministic per key, so it is the same on every client,
 * but different keys don't play in unison (review A4). Seconds in [0, 3600).
 */
export function epochFor(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) / 4294967296) * 3600;
}
