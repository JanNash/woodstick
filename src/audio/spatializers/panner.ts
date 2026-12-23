import type { V3 } from '../listener.ts';
import { Smoothed } from '../params.ts';
import type { Spatializer } from './index.ts';

/**
 * Direction-only panner (plan §3.2): distance is ours, so rolloffFactor 0. HRTF for
 * headphones, 'equalpower' for stereo speakers. Reads the context's own listener.
 */
export class PannerSpatializer implements Spatializer {
  readonly input: PannerNode;
  private readonly params: [Smoothed, Smoothed, Smoothed];

  constructor(ctx: BaseAudioContext, model: PanningModelType, pos: V3) {
    const p = (this.input = new PannerNode(ctx, {
      panningModel: model,
      distanceModel: 'linear',
      rolloffFactor: 0,
      refDistance: 1,
      maxDistance: 100000,
      positionX: pos.x,
      positionY: pos.y,
      positionZ: pos.z,
    }));
    this.params = [new Smoothed(p.positionX, 0), new Smoothed(p.positionY, 0), new Smoothed(p.positionZ, 0)];
  }

  update(ctx: BaseAudioContext, pos: V3): void {
    this.params[0].set(ctx, pos.x);
    this.params[1].set(ctx, pos.y);
    this.params[2].set(ctx, pos.z);
  }

  connect(to: AudioNode): void {
    this.input.connect(to);
  }

  disconnect(): void {
    this.input.disconnect();
  }
}
