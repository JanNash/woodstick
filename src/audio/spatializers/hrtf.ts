/**
 * Direction-only panner (plan §3.2): distance is ours, so rolloffFactor 0. HRTF for
 * headphones; 'equalpower' for speakers (M10).
 */
export function createPanner(ctx: BaseAudioContext, model: PanningModelType, pos: { x: number; y: number; z: number }): PannerNode {
  return new PannerNode(ctx, {
    panningModel: model,
    distanceModel: 'linear',
    rolloffFactor: 0,
    refDistance: 1,
    maxDistance: 100000,
    positionX: pos.x,
    positionY: pos.y,
    positionZ: pos.z,
  });
}
