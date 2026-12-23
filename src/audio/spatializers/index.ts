import type { V3 } from '../listener.ts';
import { PannerSpatializer } from './panner.ts';
import { SurroundSpatializer } from './surround.ts';
import type { ListenerPose, SurroundChannels } from './vbap.ts';

export const OUTPUT_MODES = ['headphones', 'speakers', 'surround'] as const;
export type OutputMode = (typeof OUTPUT_MODES)[number];
export const isOutputMode = (s: unknown): s is OutputMode => (OUTPUT_MODES as readonly unknown[]).includes(s);

/** The mode to use: people who chose surround have loudspeakers, so without it they get stereo speakers. */
export const usableMode = (wanted: OutputMode, surround: SurroundChannels | null): OutputMode => (wanted === 'surround' && surround === null ? 'speakers' : wanted);

/** Gives a mono signal its direction; the only part of a source that depends on the output mode. */
export interface Spatializer {
  readonly input: AudioNode;
  update(ctx: BaseAudioContext, pos: V3, pose: ListenerPose): void;
  connect(to: AudioNode): void;
  disconnect(): void;
}

export type SpatializerFactory = (ctx: BaseAudioContext, pos: V3, pose: ListenerPose) => Spatializer;

/** `channels` is null unless the mode is surround. */
export function spatializerFactory(mode: OutputMode, channels: SurroundChannels | null): SpatializerFactory {
  if (channels !== null) return (ctx, pos, pose) => new SurroundSpatializer(ctx, channels, pos, pose);
  const model: PanningModelType = mode === 'headphones' ? 'HRTF' : 'equalpower';
  return (ctx, pos) => new PannerSpatializer(ctx, model, pos);
}
