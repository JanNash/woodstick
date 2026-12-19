import { Rng } from '../core/rng.ts';

/**
 * Procedural open-air impulse response (plan §3.4): a few early hillside reflections plus
 * a short diffuse tail of filtered noise decaying by 60 dB over `decay` seconds. Stereo,
 * decorrelated per channel. Pure and seeded.
 */
export function makeImpulseResponse(sampleRate: number, decay: number, earlyMs: readonly number[], seed: string | number): [Float32Array, Float32Array] {
  const rng = new Rng(String(seed));
  const n = Math.max(1, Math.round(decay * sampleRate));
  const out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  const tailStart = Math.round(0.02 * sampleRate);
  for (let c = 0; c < 2; c++) {
    const ch = out[c]!;
    let lp = 0;
    for (let i = tailStart; i < n; i++) {
      const t = i / sampleRate;
      // Darker as it decays: the one-pole coefficient falls over time.
      const k = 0.6 - 0.4 * (t / decay);
      lp += ((rng.next() * 2 - 1) - lp) * k;
      const fadeIn = Math.min(1, (i - tailStart) / (0.03 * sampleRate));
      ch[i] = lp * Math.exp((-6.91 * t) / decay) * fadeIn * 0.5;
    }
    earlyMs.forEach((ms, j) => {
      const i = Math.round(((ms + (c === 0 ? 0 : rng.range(1, 4))) / 1000) * sampleRate);
      if (i < n) ch[i]! += 0.6 * 0.75 ** j * (rng.next() < 0.5 ? 1 : -1);
    });
  }
  return out;
}
