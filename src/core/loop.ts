/**
 * Fixed-timestep accumulator. Pure: the caller supplies the frame dt
 * (the requestAnimationFrame driver lives in app/frameDriver.ts).
 */
export interface FixedLoopOptions {
  /** Sim ticks per second. */
  tickRate: number;
  /** Spiral-of-death clamp: at most this many ticks per advance() call. */
  maxTicksPerFrame: number;
}

export interface AdvanceResult {
  /** Ticks run during this advance() call. */
  ticks: number;
  /** Interpolation factor between the previous and the current snapshot, in [0, 1). */
  alpha: number;
  /** Seconds of backlog dropped by the clamp in this call (0 normally). */
  dropped: number;
}

export class FixedLoop {
  readonly tickDt: number;
  private accumulator = 0;
  private readonly maxTicks: number;
  private readonly onTick: (dt: number) => void;

  constructor(options: FixedLoopOptions, onTick: (dt: number) => void) {
    if (!(options.tickRate > 0)) throw new Error('tickRate must be > 0');
    if (!(options.maxTicksPerFrame >= 1)) throw new Error('maxTicksPerFrame must be >= 1');
    this.tickDt = 1 / options.tickRate;
    this.maxTicks = Math.floor(options.maxTicksPerFrame);
    this.onTick = onTick;
  }

  advance(frameDt: number): AdvanceResult {
    // Negative or NaN dt (clock hiccups) counts as zero.
    this.accumulator += Number.isFinite(frameDt) && frameDt > 0 ? frameDt : 0;
    let ticks = 0;
    while (this.accumulator >= this.tickDt && ticks < this.maxTicks) {
      this.onTick(this.tickDt);
      this.accumulator -= this.tickDt;
      ticks++;
    }
    let dropped = 0;
    if (this.accumulator >= this.tickDt) {
      // Clamp hit: keep the fractional part only, drop whole ticks of backlog.
      const keep = this.accumulator % this.tickDt;
      dropped = this.accumulator - keep;
      this.accumulator = keep;
    }
    return { ticks, alpha: this.accumulator / this.tickDt, dropped };
  }
}
