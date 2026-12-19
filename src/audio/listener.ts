import { Smoothed } from './params.ts';

export interface V3 { x: number; y: number; z: number }

/**
 * setListener(pos, fwd, up) over both listener APIs (plan §3.1): AudioParams where they
 * exist (Chrome, Safari), setPosition/setOrientation otherwise (Firefox).
 */
export class Listener {
  private readonly params: Smoothed[] | null;
  private readonly listener: AudioListener;
  constructor(ctx: BaseAudioContext) {
    this.listener = ctx.listener;
    const l = ctx.listener;
    this.params = l.positionX
      ? [l.positionX, l.positionY, l.positionZ, l.forwardX, l.forwardY, l.forwardZ, l.upX, l.upY, l.upZ].map((p) => new Smoothed(p, 0))
      : null;
  }

  /** τ is short: the listener turns with the mouse, so lag would be audible. */
  set(ctx: BaseAudioContext, pos: V3, fwd: V3, up: V3): void {
    const v = [pos.x, pos.y, pos.z, fwd.x, fwd.y, fwd.z, up.x, up.y, up.z];
    if (this.params) this.params.forEach((p, i) => p.set(ctx, v[i]!, 0.01));
    else {
      this.listener.setPosition(pos.x, pos.y, pos.z);
      this.listener.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }
}
