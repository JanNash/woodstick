/** Voice management (plan §3.7): which positional sources get a real voice this frame. Pure. */
export interface VoiceCandidate {
  id: string;
  distance: number;
  maxDistance: number;
  /** Total gain in dB: trim + distance gain (+ bus gains, if known). */
  gainDb: number;
  active: boolean;
}

export const INAUDIBLE_DB = -60;
/** Active sources keep their voice a little beyond the limits, so they don't flap at the edge. */
const HYSTERESIS_M = 1.05;
const HYSTERESIS_DB = 3;

/** Returns the ids that should be active: audible, within range, the loudest `maxVoices`. */
export function selectVoices(candidates: readonly VoiceCandidate[], maxVoices: number): Set<string> {
  const audible = candidates.filter((c) => {
    const range = c.active ? c.maxDistance * HYSTERESIS_M : c.maxDistance;
    const floor = c.active ? INAUDIBLE_DB - HYSTERESIS_DB : INAUDIBLE_DB;
    return c.distance <= range && c.gainDb > floor;
  });
  // Loudest first; active sources win ties so voices don't swap back and forth.
  audible.sort((a, b) => b.gainDb + (b.active ? HYSTERESIS_DB : 0) - (a.gainDb + (a.active ? HYSTERESIS_DB : 0)));
  return new Set(audible.slice(0, maxVoices).map((c) => c.id));
}
