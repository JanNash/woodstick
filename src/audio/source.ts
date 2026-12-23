import { AIR_Q_DB, airCutoff, dbToGain, delayChange, distanceGain, limitDelayRate, epochFor, gainToDb, loopOffset, propagationDelay, reverbSend, type CategoryCurve } from './distance.ts';
import { Smoothed } from './params.ts';
import type { Spatializer, SpatializerFactory } from './spatializers/index.ts';
import type { ListenerPose } from './spatializers/vbap.ts';
import type { V3 } from './listener.ts';

export interface SourceDef {
  id: string;
  /** Audio manifest id. */
  audioId: string;
  category: string;
  curve: CategoryCurve;
  /** Manifest trim + per-emitter gain, dB. */
  gainDb: number;
  loop?: { start: number; end: number } | undefined;
  /** Play one channel of a stereo buffer. */
  channel?: 0 | 1 | undefined;
  /** Loop-phase key: sources with the same key play in step (default: the source id). */
  sync?: string | undefined;
  /** World position this frame; null = nowhere (silent, virtualized). */
  position(): V3 | null;
  /** Extra amplitude 0..1 this frame (stage crossfades); 0 = silent, virtualized. */
  level?: (() => number) | undefined;
  /** NPC this sound belongs to (its guitar): exempt from conversation focus with that NPC. */
  owner?: string | undefined;
}

/** Below this level a source counts as silent. */
const MIN_LEVEL = 0.001;

/** Nodes that exist only while the source has a voice. */
interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  air: BiquadFilterNode;
  delay: DelayNode | null;
  /** Last node before the spatializer. */
  tail: AudioNode;
  delayNow: number;
  /** Until this audio time a delay snap owns the gain; don't schedule over it. */
  snapUntil: number;
  spatializer: Spatializer;
  send: GainNode;
  g: Smoothed;
  f: Smoothed;
  d: Smoothed | null;
  s: Smoothed;
}

const FADE = 0.05;
const MAX_DELAY = 2.5;

/**
 * One positional source (plan §3.2): buffer → gain (trim × distance) → air lowpass →
 * propagation delay → panner → category bus, plus a reverb send after the delay.
 */
export class PositionalSource {
  readonly def: SourceDef;
  buffer: AudioBuffer | null = null;
  distance = Infinity;
  /** Trim + distance gain, dB (for voice selection and the debug overlay). */
  gainDb = -Infinity;
  cutoff = 20000;
  private voice: Voice | null = null;
  private pos: V3 | null = null;

  constructor(def: SourceDef) {
    this.def = def;
  }

  /** Position measured this frame (null = nowhere). */
  get position(): V3 | null {
    return this.pos;
  }

  /** Attention focus offsets for this frame (after measure()). */
  applyAttention(db: number, cutoff: number): void {
    this.gainDb += db;
    this.cutoff = Math.min(this.cutoff, cutoff);
  }

  get active(): boolean {
    return this.voice !== null;
  }

  /** Measure against the listener; returns false if the source has no position. */
  measure(listener: V3): boolean {
    const level = this.def.level ? this.def.level() : 1;
    this.pos = level > MIN_LEVEL ? this.def.position() : null;
    if (!this.pos) {
      this.distance = Infinity;
      this.gainDb = -Infinity;
      return false;
    }
    this.distance = Math.hypot(this.pos.x - listener.x, this.pos.y - listener.y, this.pos.z - listener.z);
    this.gainDb = this.def.gainDb + gainToDb(distanceGain(this.distance, this.def.curve) * level);
    this.cutoff = airCutoff(this.distance, this.def.curve);
    return true;
  }

  /** `sendScale`: the category's volume setting, which the reverb send would otherwise bypass. */
  activate(ctx: AudioContext, bus: AudioNode, reverb: AudioNode, make: SpatializerFactory, pose: ListenerPose, sendScale = 1): void {
    if (this.voice || !this.buffer || !this.pos) return;
    const c = this.def.curve;
    const src = new AudioBufferSourceNode(ctx, { buffer: this.buffer, loop: true });
    const loop = this.def.loop ?? { start: 0, end: this.buffer.duration };
    src.loopStart = loop.start;
    src.loopEnd = Math.min(loop.end, this.buffer.duration);
    const gain = new GainNode(ctx, { gain: 0 });
    const air = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: this.cutoff, Q: AIR_Q_DB });
    const delayNow = Math.min(MAX_DELAY, propagationDelay(this.distance, c));
    const delay = c.propagation !== false ? new DelayNode(ctx, { maxDelayTime: MAX_DELAY, delayTime: delayNow }) : null;
    const spatializer = make(ctx, this.pos, pose);
    const send = new GainNode(ctx, { gain: reverbSend(this.distance, c) * sendScale });
    if (this.def.channel !== undefined && this.buffer.numberOfChannels > 1) {
      const split = new ChannelSplitterNode(ctx, { numberOfOutputs: this.buffer.numberOfChannels });
      src.connect(split);
      split.connect(gain, this.def.channel);
    } else src.connect(gain);
    gain.connect(air);
    const tail: AudioNode = delay ? (air.connect(delay), delay) : air;
    tail.connect(spatializer.input);
    spatializer.connect(bus);
    tail.connect(send).connect(reverb);
    const v: Voice = {
      src, gain, air, delay, tail, delayNow, snapUntil: 0, spatializer, send,
      g: new Smoothed(gain.gain), f: new Smoothed(air.frequency), d: delay ? new Smoothed(delay.delayTime) : null, s: new Smoothed(send.gain),
    };
    // Fade in over FADE from silence; start where the loop "would be" (clock-anchored).
    v.g.set(ctx, dbToGain(this.gainDb), FADE / 3);
    src.start(ctx.currentTime, loopOffset(ctx.currentTime, epochFor(this.def.sync ?? this.def.id), src.loopStart, src.loopEnd));
    this.voice = v;
  }

  /** Swap the part that depends on the output mode (plan §3.5); the engine mutes the output meanwhile. */
  respatialize(ctx: AudioContext, bus: AudioNode, make: SpatializerFactory, pose: ListenerPose): void {
    const v = this.voice;
    if (!v || !this.pos) return;
    v.tail.disconnect(v.spatializer.input);
    v.spatializer.disconnect();
    v.spatializer = make(ctx, this.pos, pose);
    v.tail.connect(v.spatializer.input);
    v.spatializer.connect(bus);
  }

  /** Fade out, then stop and drop the nodes. */
  virtualize(ctx: AudioContext): void {
    const v = this.voice;
    if (!v) return;
    this.voice = null;
    v.gain.gain.cancelScheduledValues(ctx.currentTime);
    v.gain.gain.setTargetAtTime(0, ctx.currentTime, FADE / 3);
    v.src.stop(ctx.currentTime + FADE * 2);
    v.src.onended = () => {
      v.src.disconnect();
      v.send.disconnect();
      v.spatializer.disconnect();
    };
  }

  /** Per frame while active: smoothed gain, cutoff, delay, send and position. */
  update(ctx: AudioContext, pose: ListenerPose, dt = 0, dopplerLimit: number | null = null, sendScale = 1): void {
    const v = this.voice;
    if (!v || !this.pos) return;
    const c = this.def.curve;
    const target = Math.min(MAX_DELAY, propagationDelay(this.distance, c));
    const jump = delayChange(v.delayNow, target) === 'snap';
    const delay = dopplerLimit !== null && !jump ? limitDelayRate(v.delayNow, target, dt, dopplerLimit) : target;
    if (v.delay && v.d && jump) {
      // A jump (teleport): dip, move the delay while silent, come back. Gliding it would bend the pitch.
      const now = ctx.currentTime;
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setTargetAtTime(0, now, FADE / 3);
      v.delay.delayTime.cancelScheduledValues(now);
      v.delay.delayTime.setValueAtTime(delay, now + FADE * 2);
      v.gain.gain.setTargetAtTime(dbToGain(this.gainDb), now + FADE * 2, FADE / 3);
      v.d.forget(delay);
      v.g.forget(dbToGain(this.gainDb));
      v.snapUntil = now + FADE * 2;
    } else {
      if (ctx.currentTime >= v.snapUntil) v.g.set(ctx, dbToGain(this.gainDb));
      v.d?.set(ctx, delay, 0.2);
    }
    v.delayNow = delay;
    v.f.set(ctx, this.cutoff);
    v.s.set(ctx, reverbSend(this.distance, c) * sendScale);
    v.spatializer.update(ctx, this.pos, pose);
  }
}
