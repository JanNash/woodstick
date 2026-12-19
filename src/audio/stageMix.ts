import type { StagePhase } from '../sim/systems/lineup.ts';

/**
 * Crossfades for the stage feed (plan M6). Each stage loop and each stage phase has a
 * fade position 0..1 that moves linearly towards 1 while it is wanted and towards 0
 * otherwise, over `fadeSeconds` of real time; levels are equal-power (sin) so a
 * crossfade between two loops keeps the loudness steady. Pure: no Web Audio.
 */
export class StageMix {
  private readonly pos = new Map<string, number>();
  private started = false;

  readonly fadeSeconds: number;

  constructor(fadeSeconds = 3) {
    this.fadeSeconds = fadeSeconds;
  }

  /**
   * Advance by dt real seconds. `audio` is the loop that should play (the act's, the
   * changeover loop, or null when the stage is closed). The first update snaps, so the
   * game doesn't start with a fade-in.
   */
  update(dt: number, audio: string | null, phase: StagePhase): void {
    const want = new Set([`phase:${phase}`]);
    if (audio !== null) want.add(`audio:${audio}`);
    for (const k of want) if (!this.pos.has(k)) this.pos.set(k, 0);
    const step = this.started ? dt / this.fadeSeconds : 1;
    for (const [k, p] of this.pos) this.pos.set(k, want.has(k) ? Math.min(1, p + step) : Math.max(0, p - step));
    this.started = true;
  }

  /** Amplitude 0..1 for a stage loop. */
  level(audio: string): number {
    return equalPower(this.pos.get(`audio:${audio}`) ?? 0);
  }

  /** Amplitude 0..1 for sounds that only play in one stage phase. */
  phaseLevel(phase: StagePhase): number {
    return equalPower(this.pos.get(`phase:${phase}`) ?? 0);
  }
}

function equalPower(x: number): number {
  return Math.sin((x * Math.PI) / 2);
}
