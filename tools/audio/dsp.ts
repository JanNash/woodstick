/** Small offline DSP toolkit for the placeholder generator (Node, deterministic). */
import { Rng } from '../../src/core/rng.ts';

export const SR = 48000;

/** A loop buffer: writes past the end wrap to the start, so tails make the loop seamless. */
export class LoopBuffer {
  readonly data: Float32Array;
  readonly seconds: number;
  constructor(seconds: number) {
    this.seconds = seconds;
    this.data = new Float32Array(Math.round(seconds * SR));
  }
  add(start: number, samples: ArrayLike<number>, gain = 1): void {
    const n = this.data.length;
    let i0 = Math.round(start * SR) % n;
    if (i0 < 0) i0 += n;
    for (let i = 0; i < samples.length; i++) this.data[(i0 + i) % n]! += (samples[i] ?? 0) * gain;
  }
}

/** Karplus–Strong plucked string. */
export function pluck(rng: Rng, freq: number, seconds: number, opts: { decay?: number; bright?: number; amp?: number } = {}): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  const period = Math.max(2, Math.round(SR / freq));
  const buf = new Float32Array(period);
  const bright = opts.bright ?? 0.5;
  let last = 0;
  for (let i = 0; i < period; i++) {
    const w = rng.next() * 2 - 1;
    last = last + (w - last) * (0.3 + 0.7 * bright); // lowpassed excitation
    buf[i] = last;
  }
  const decay = opts.decay ?? 0.996;
  const amp = opts.amp ?? 1;
  let idx = 0;
  for (let i = 0; i < out.length; i++) {
    const a = buf[idx]!;
    const b = buf[(idx + 1) % period]!;
    const v = decay * 0.5 * (a + b);
    buf[idx] = v;
    out[i] = a * amp;
    idx = (idx + 1) % period;
  }
  return out;
}

/** RBJ biquad, processed in place. */
export function biquad(x: Float32Array, type: 'lowpass' | 'highpass' | 'bandpass', freq: number, q: number): Float32Array {
  const w0 = (2 * Math.PI * freq) / SR;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  let b0: number, b1: number, b2: number;
  if (type === 'lowpass') { b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2; }
  else if (type === 'highpass') { b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2; }
  else { b0 = alpha; b1 = 0; b2 = -alpha; }
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!;
    const y = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = xi; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

export function noise(rng: Rng, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < out.length; i++) out[i] = rng.next() * 2 - 1;
  return out;
}

export function envelope(x: Float32Array, attack: number, decay: number): Float32Array {
  const a = Math.max(1, Math.round(attack * SR));
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    const env = i < a ? i / a : Math.exp(-(t - attack) / decay);
    x[i]! *= env;
  }
  return x;
}

export function rmsDb(x: Float32Array): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i]! * x[i]!;
  return 10 * Math.log10(s / x.length + 1e-20);
}

/**
 * Normalise to an approximate loudness target. LUFS ≈ RMS dBFS − 0.691 (K-weighting
 * ignored; good enough for placeholders, plan §0.6). Soft-limits peaks above −1 dBFS.
 */
export function normalise(x: Float32Array, targetLufs: number): Float32Array {
  const gain = 10 ** ((targetLufs + 0.691 - rmsDb(x)) / 20);
  const ceiling = 0.89;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]! * gain;
    x[i] = Math.abs(v) <= ceiling ? v : Math.sign(v) * (ceiling + (1 - ceiling) * Math.tanh((Math.abs(v) - ceiling) / (1 - ceiling)));
  }
  return x;
}

/** 16-bit PCM WAV. channels: one Float32Array per channel, equal lengths. */
export function encodeWav(channels: Float32Array[]): Uint8Array {
  const n = channels[0]!.length;
  const ch = channels.length;
  const bytes = new Uint8Array(44 + n * ch * 2);
  const v = new DataView(bytes.buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * ch * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const s = Math.max(-1, Math.min(1, channels[c]![i]!));
    v.setInt16(o, Math.round(s * 32767), true);
    o += 2;
  }
  return bytes;
}
