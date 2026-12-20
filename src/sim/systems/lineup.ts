/**
 * Stage lineup (plan M6): which act is on is a pure function of festival time.
 * Acts are [from, to) intervals in festival seconds, sorted and non-overlapping
 * (content cross-refs guarantee this).
 */
export interface ActDef {
  id: string;
  from: number;
  to: number;
}

export type StagePhase = 'act' | 'changeover' | 'closed';

export interface StageState {
  phase: StagePhase;
  /** The act playing ('act'), or the next act ('changeover'); null when closed. */
  act: string | null;
  /** The act that played before ('changeover'), else null. */
  prev: string | null;
}

/**
 * The stage at festival time t: an act from its `from` (inclusive) to its `to`
 * (exclusive), a changeover between two acts, and closed before the first act and
 * from the end of the last one.
 */
export function currentAct(acts: readonly ActDef[], t: number): StageState {
  for (let i = 0; i < acts.length; i++) {
    const a = acts[i]!;
    if (t < a.from) return i === 0 ? CLOSED : { phase: 'changeover', act: a.id, prev: acts[i - 1]!.id };
    if (t < a.to) return { phase: 'act', act: a.id, prev: null };
  }
  return CLOSED;
}

const CLOSED: StageState = { phase: 'closed', act: null, prev: null };

export function sortActs<T extends ActDef>(acts: readonly T[]): T[] {
  return [...acts].sort((a, b) => a.from - b.from);
}

/**
 * The next time after t at which the stage changes (an act starts or ends), or null after
 * the last act. Used by the dev "next act" key.
 */
export function nextStageBoundary(acts: readonly ActDef[], t: number): number | null {
  let best: number | null = null;
  for (const a of acts) {
    for (const b of [a.from, a.to]) if (b > t + 1e-6 && (best === null || b < best)) best = b;
  }
  return best;
}

/**
 * The latest stage change before t (ignoring the last 2 s, so pressing "previous" again
 * right after a jump goes one further back), or null before the first act. Dev key Shift+N.
 */
export function prevStageBoundary(acts: readonly ActDef[], t: number): number | null {
  let best: number | null = null;
  for (const a of acts) {
    for (const b of [a.from, a.to]) if (b < t - 2 && (best === null || b > best)) best = b;
  }
  return best;
}
