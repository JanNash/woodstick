import { LFE_CHANNEL, type SurroundChannels } from './spatializers/vbap.ts';

export interface LimiterSettings {
  threshold_db: number;
  ratio: number;
}

/** A piece of graph with one way in and one way out. */
export interface Stage {
  input: AudioNode;
  output: AudioNode;
  disconnect(): void;
}

const limiterNode = (ctx: BaseAudioContext, l: LimiterSettings) =>
  new DynamicsCompressorNode(ctx, { threshold: l.threshold_db, ratio: l.ratio, knee: 6, attack: 0.003, release: 0.25 });

/**
 * The soft limiter (plan §3.2). A compressor handles two channels at most and would fold
 * surround down to stereo, so there each pair of channels gets its own.
 */
export function createLimiter(ctx: BaseAudioContext, settings: LimiterSettings, channels: SurroundChannels | null): Stage {
  if (channels === null) {
    const node = limiterNode(ctx, settings);
    return { input: node, output: node, disconnect: () => node.disconnect() };
  }
  const split = new ChannelSplitterNode(ctx, { numberOfOutputs: channels });
  const merge = new ChannelMergerNode(ctx, { numberOfInputs: channels });
  const nodes: AudioNode[] = [split, merge];
  for (let c = 0; c < channels; c += 2) {
    const pair = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    const back = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    const limiter = limiterNode(ctx, settings);
    split.connect(pair, c, 0);
    split.connect(pair, c + 1, 1);
    pair.connect(limiter).connect(back);
    back.connect(merge, 0, c);
    back.connect(merge, 1, c + 1);
    nodes.push(pair, limiter, back);
  }
  return { input: split, output: merge, disconnect: () => nodes.forEach((n) => n.disconnect()) };
}

/**
 * Spreads a stereo signal (ambience beds, reverb) over the front and surround speakers, so
 * they surround the listener too. Same total power; in the stereo modes it passes through.
 */
export function createSpread(ctx: BaseAudioContext, channels: SurroundChannels | null): Stage {
  if (channels === null) {
    const node = new GainNode(ctx);
    return { input: node, output: node, disconnect: () => node.disconnect() };
  }
  const input = new GainNode(ctx, { gain: Math.SQRT1_2, channelCount: 2, channelCountMode: 'explicit' });
  const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
  const merge = new ChannelMergerNode(ctx, { numberOfInputs: channels });
  input.connect(split);
  // The last pair is the surround pair (5.1) or the side pair (7.1).
  for (const [left, right] of [[0, 1], [channels - 2, channels - 1]] as const) {
    split.connect(merge, 0, left);
    split.connect(merge, 1, right);
  }
  return { input, output: merge, disconnect: () => [input, split, merge].forEach((n) => n.disconnect()) };
}

/** The deep end of the stage for the subwoofer: every channel summed, low-passed. */
export function createSubwooferSend(ctx: BaseAudioContext, channels: SurroundChannels): Stage {
  const split = new ChannelSplitterNode(ctx, { numberOfOutputs: channels });
  const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 90, channelCount: 1, channelCountMode: 'explicit' });
  const level = new GainNode(ctx, { gain: 0.5 });
  const merge = new ChannelMergerNode(ctx, { numberOfInputs: channels });
  for (let c = 0; c < channels; c++) if (c !== LFE_CHANNEL) split.connect(low, c);
  low.connect(level).connect(merge, 0, LFE_CHANNEL);
  return { input: split, output: merge, disconnect: () => [split, low, level, merge].forEach((n) => n.disconnect()) };
}

/** Set the device's channel count; false if the browser or device refuses. */
export function setDestinationChannels(ctx: BaseAudioContext, channels: SurroundChannels | null): boolean {
  const d = ctx.destination;
  try {
    d.channelCount = channels ?? 2;
    d.channelInterpretation = channels === null ? 'speakers' : 'discrete';
    return true;
  } catch (e) {
    console.warn(`Setting ${channels ?? 2} output channels failed`, e);
    return false;
  }
}
