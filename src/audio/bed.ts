import { epochFor, loopOffset } from './distance.ts';
import { Smoothed } from './params.ts';

export interface BedDef {
  id: string;
  audioId: string;
  /** Amplitude now, trims included; 0 = silent (not even loaded until it is first needed). */
  level: () => number;
  loop?: { start: number; end: number } | undefined;
}

/** Time constant of level changes: also hides jumps of the clock. */
const TAU_S = 0.5;

/** A stereo ambience loop without a position (plan §3.8). */
export class AmbienceBed {
  readonly def: BedDef;
  buffer: AudioBuffer | null = null;
  requested = false;
  private voice: { src: AudioBufferSourceNode; node: GainNode; gain: Smoothed } | null = null;

  constructor(def: BedDef) {
    this.def = def;
  }

  /** The output changed under it. */
  reconnect(bus: AudioNode): void {
    this.voice?.node.disconnect();
    this.voice?.node.connect(bus);
  }

  update(ctx: AudioContext, bus: AudioNode): void {
    if (!this.buffer) return;
    if (!this.voice) {
      const src = new AudioBufferSourceNode(ctx, { buffer: this.buffer, loop: true });
      const loop = this.def.loop ?? { start: 0, end: this.buffer.duration };
      src.loopStart = loop.start;
      src.loopEnd = Math.min(loop.end, this.buffer.duration);
      const gain = new GainNode(ctx, { gain: 0 });
      src.connect(gain).connect(bus);
      src.start(ctx.currentTime, loopOffset(ctx.currentTime, epochFor(this.def.id), src.loopStart, src.loopEnd));
      this.voice = { src, node: gain, gain: new Smoothed(gain.gain) };
    }
    this.voice.gain.set(ctx, this.def.level(), TAU_S);
  }
}
