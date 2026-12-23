import type { V3 } from '../listener.ts';
import { Smoothed } from '../params.ts';
import type { Spatializer } from './index.ts';
import { LAYOUTS, azimuthOf, spreadAt, vbapGains, type ListenerPose, type SurroundChannels } from './vbap.ts';

/** One gain per speaker into a multichannel merger (plan §3.5). */
export class SurroundSpatializer implements Spatializer {
  readonly input: GainNode;
  private readonly merger: ChannelMergerNode;
  private readonly gains: { channel: number; param: Smoothed }[];
  private readonly channels: SurroundChannels;

  constructor(ctx: BaseAudioContext, channels: SurroundChannels, pos: V3, pose: ListenerPose) {
    this.channels = channels;
    this.input = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit' });
    this.merger = new ChannelMergerNode(ctx, { numberOfInputs: channels });
    const start = this.levels(pos, pose);
    this.gains = LAYOUTS[channels].filter((s) => s.azimuth !== null).map(({ channel }) => {
      const g = new GainNode(ctx, { gain: start[channel]! });
      this.input.connect(g).connect(this.merger, 0, channel);
      return { channel, param: new Smoothed(g.gain) };
    });
  }

  private levels(pos: V3, pose: ListenerPose): number[] {
    return vbapGains(LAYOUTS[this.channels], azimuthOf(pose, pos), spreadAt(Math.hypot(pos.x - pose.pos.x, pos.z - pose.pos.z)));
  }

  update(ctx: BaseAudioContext, pos: V3, pose: ListenerPose): void {
    const g = this.levels(pos, pose);
    for (const s of this.gains) s.param.set(ctx, g[s.channel]!, 0.02);
  }

  connect(to: AudioNode): void {
    this.merger.connect(to);
  }

  disconnect(): void {
    this.input.disconnect();
    this.merger.disconnect();
  }
}
