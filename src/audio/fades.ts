/**
 * Keyed on/off fades in real time (pure): `level(key, on)` eases each key's amplitude
 * towards 1 or 0 over `seconds`, equal-power. Advance the clock once per frame with tick().
 */
export class Fades {
  private now = 0;
  private readonly keys = new Map<string, { x: number; at: number }>();
  readonly seconds: number;

  constructor(seconds: number) {
    this.seconds = seconds;
  }

  tick(dt: number): void {
    this.now += dt;
  }

  /** Amplitude 0..1. A key starts at its first state, without a fade. */
  level(key: string, on: boolean): number {
    let k = this.keys.get(key);
    if (!k) this.keys.set(key, (k = { x: on ? 1 : 0, at: this.now }));
    const step = (this.now - k.at) / this.seconds;
    k.x = on ? Math.min(1, k.x + step) : Math.max(0, k.x - step);
    k.at = this.now;
    return Math.sin((k.x * Math.PI) / 2);
  }
}
