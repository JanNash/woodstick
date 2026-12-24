/**
 * Placeholder sound recipes (plan §0.6). Self-made synthesis, released as CC0. Music is
 * built only from drum patterns, bass roots and strummed chords from a fixed table of
 * generic progressions; there are no melodies, so nothing imitates an identifiable song.
 */
import { Rng } from '../../src/core/rng.ts';
import { LoopBuffer, SR, biquad, envelope, noise, pluck } from './dsp.ts';

export interface Rendered {
  channels: Float32Array[];
  /** Loop points in seconds (whole buffer). */
  loop: { start: number; end: number };
}

// Chord voicings (Hz), low to high.
const CHORDS: Record<string, number[]> = {
  G: [98.0, 123.47, 146.83, 196.0, 246.94, 392.0],
  C: [130.81, 164.81, 196.0, 261.63, 329.63],
  D: [146.83, 220.0, 293.66, 369.99],
  Em: [82.41, 123.47, 164.81, 196.0, 246.94, 329.63],
  A: [110.0, 164.81, 220.0, 277.18, 329.63],
  E: [82.41, 123.47, 164.81, 207.65, 246.94, 329.63],
  Am: [110.0, 164.81, 220.0, 261.63, 329.63],
  F: [87.31, 130.81, 174.61, 220.0, 261.63, 349.23],
  Bm: [123.47, 185.0, 246.94, 293.66, 369.99],
};
const ROOT: Record<string, number> = { G: 49.0, C: 65.41, D: 73.42, Em: 41.2, A: 55.0, E: 41.2, Am: 55.0, F: 43.65, Bm: 61.74 };

/** Fixed, generic progressions (one chord per bar). */
export const PROGRESSIONS = {
  folk: ['G', 'C', 'D', 'G', 'Em', 'C', 'D', 'G'],
  blues: ['A', 'A', 'D', 'A', 'E', 'D', 'A', 'E'],
  minor: ['Em', 'D', 'C', 'D', 'Em', 'D', 'C', 'Bm'],
  rock: ['E', 'A', 'E', 'D', 'E', 'A', 'D', 'A'],
  soul: ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G'],
} as const;
export type ProgressionName = keyof typeof PROGRESSIONS;

function strum(buf: LoopBuffer, rng: Rng, t: number, chord: string, down: boolean, amp: number, opts: { decay?: number; bright?: number; spread?: number; transpose?: number } = {}): void {
  const notes = CHORDS[chord]!.map((f) => f * (opts.transpose ?? 1));
  const order = down ? notes : [...notes].reverse().slice(0, 4);
  const spread = opts.spread ?? 0.012;
  order.forEach((f, i) => {
    buf.add(t + i * spread + rng.range(0, 0.003), pluck(rng, f, 2.2, { decay: opts.decay ?? 0.9965, bright: opts.bright ?? 0.55, amp: amp * rng.range(0.8, 1) }));
  });
}

/** Acoustic campfire strumming, 8 bars of the folk progression at `bpm`. */
export function acousticStrum(seed: string, bpm: number): Rendered {
  const rng = new Rng(seed);
  const beat = 60 / bpm;
  const bars = 8;
  const buf = new LoopBuffer(bars * 4 * beat);
  // D D U U D U on eighths: positions in eighths within the bar.
  const pattern: [number, boolean, number][] = [[0, true, 1], [2, true, 0.8], [3, false, 0.5], [5, false, 0.55], [6, true, 0.75], [7, false, 0.5]];
  PROGRESSIONS.folk.forEach((chord, bar) => {
    for (const [eighth, down, amp] of pattern) strum(buf, rng, (bar * 4 + eighth / 2) * beat + rng.range(-0.008, 0.008), chord, down, amp);
  });
  biquad(buf.data, 'highpass', 70, 0.7);
  return { channels: [buf.data], loop: { start: 0, end: buf.seconds } };
}

/**
 * Generic band jam: drums, bass roots, distorted strummed chords. Stereo in the late-60s
 * hard-panned style: left = drums + rhythm guitar, right = bass + a second guitar on the
 * off-beats + shaker. The two channels share tempo and chords but no sounds, so two PA
 * towers fed one channel each don't comb-filter (review A1).
 */
export function bandJam(seed: string, bpm: number, progression: ProgressionName, drive: number, feel: 'straight' | 'shuffle' = 'straight'): Rendered {
  const rng = new Rng(seed);
  const beat = 60 / bpm;
  // Shuffle: the off-beat eighth lands two thirds into the beat instead of halfway.
  const off = feel === 'shuffle' ? 2 / 3 : 1 / 2;
  const chords = PROGRESSIONS[progression];
  const bars = chords.length;
  const L = new LoopBuffer(bars * 4 * beat);
  const R = new LoopBuffer(bars * 4 * beat);
  const kick = () => {
    const n = Math.round(0.35 * SR);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      phase += (2 * Math.PI * (48 + 90 * Math.exp(-t * 28))) / SR;
      out[i] = Math.sin(phase) * Math.exp(-t * 9);
    }
    return out;
  };
  const snare = () => {
    const n = biquad(envelope(noise(rng, 0.25), 0.001, 0.07), 'bandpass', 1800, 0.7);
    for (let i = 0; i < n.length; i++) n[i]! += Math.sin((2 * Math.PI * 190 * i) / SR) * Math.exp(-i / SR / 0.05) * 0.5;
    return n;
  };
  const hat = () => biquad(envelope(noise(rng, 0.06), 0.0005, 0.018), 'highpass', 7000, 0.7);
  const shaker = () => biquad(envelope(noise(rng, 0.09), 0.02, 0.03), 'bandpass', 5000, 1.2);
  const guitarBar = (chord: string, hits: readonly (readonly [number, boolean, number])[], octave: number) => {
    const g = new LoopBuffer(4 * beat + 2.5);
    for (const [pos, down, amp] of hits) strum(g, rng, pos * beat, chord, down, amp, { decay: 0.9975, bright: octave > 1 ? 0.9 : 0.8, spread: 0.006, transpose: octave });
    for (let i = 0; i < g.data.length; i++) g.data[i] = Math.tanh(g.data[i]! * drive) / Math.tanh(drive);
    return biquad(g.data, 'lowpass', 3500, 0.7);
  };
  const K = kick();
  chords.forEach((chord, bar) => {
    const t0 = bar * 4 * beat;
    for (let b = 0; b < 4; b++) {
      if (b === 0 || b === 2 || (b === 3 && rng.next() < 0.3)) L.add(t0 + b * beat, K, 0.9);
      if (b === 1 || b === 3) L.add(t0 + b * beat, snare(), 0.55);
      for (let e = 0; e < 2; e++) L.add(t0 + (b + e * off) * beat, hat(), e === 0 ? 0.25 : 0.15);
      for (let e = 0; e < 4; e++) R.add(t0 + (b + e / 4) * beat + rng.range(0, 0.01), shaker(), e % 2 === 0 ? 0.2 : 0.12);
      // Bass (right): root on each beat, saw through a lowpass.
      const f = ROOT[chord]! * (b === 2 && rng.next() < 0.5 ? 1.5 : 1);
      const n = Math.round(beat * 0.9 * SR);
      const bass = new Float32Array(n);
      for (let i = 0; i < n; i++) bass[i] = (((f * i) / SR) % 1) * 2 - 1;
      R.add(t0 + b * beat, envelope(biquad(bass, 'lowpass', 400, 0.8), 0.005, 0.35), 0.6);
    }
    // Rhythm guitar (left) on 1 and 3; second guitar (right) on the off-beats, an octave up.
    L.add(t0, guitarBar(chord, [[0, true, 1], [2, true, 0.8], [2 + off, false, 0.5], [3 + off, false, 0.4]], 1), 0.4);
    R.add(t0, guitarBar(chord, [[off, false, 0.6], [1 + off, false, 0.6], [2 + off, false, 0.6], [3 + off, false, 0.6]], 2), 0.35);
  });
  return { channels: [L.data, R.data], loop: { start: 0, end: L.seconds } };
}

/**
 * Changeover: sparse guitar tuning plucks and mic-thump hits. Stereo with different
 * events per side (a guitarist left, a bassist and mic checks right), so the two PA
 * towers don't comb-filter.
 */
export function tuning(seed: string): Rendered {
  const side = (s: string, notes: number[], thumps: number) => {
    const rng = new Rng(s);
    const buf = new LoopBuffer(16);
    for (let t = rng.range(0.2, 1); t < 15.5; t += rng.range(0.8, 2.4)) {
      const f = rng.pick(notes) * rng.range(0.985, 1.015);
      buf.add(t, pluck(rng, f, 2.5, { decay: 0.998, bright: 0.7 }), 0.6);
      if (rng.next() < thumps) buf.add(t + 0.4, biquad(envelope(noise(rng, 0.2), 0.002, 0.05), 'lowpass', 300, 0.7), 1.2);
    }
    return buf.data;
  };
  return { channels: [side(`${seed}/L`, [146.83, 196, 246.94, 329.63], 0.1), side(`${seed}/R`, [41.2, 55, 73.42, 98], 0.4)], loop: { start: 0, end: 16 } };
}

/** A large crowd between sets: many overlapping chatter voices over a low murmur, softened by distance. */
export function crowd(seed: string, seconds: number): Rendered {
  const voices = chatter(seed, 14, seconds).channels[0]!;
  const rng = new Rng(`${seed}/bed`);
  const bed = biquad(noise(rng, seconds), 'lowpass', 600, 0.6);
  const out = new Float32Array(voices.length);
  for (let i = 0; i < out.length; i++) out[i] = voices[i]! * 0.7 + (bed[i] ?? 0) * 0.25;
  return { channels: [biquad(out, 'lowpass', 3000, 0.7)], loop: { start: 0, end: seconds } };
}

/** Unintelligible small-group chatter: formant-filtered pulse trains in syllables, with pauses and laughs. */
export function chatter(seed: string, voices: number, seconds: number): Rendered {
  const rng = new Rng(seed);
  const buf = new LoopBuffer(seconds);
  const VOWELS = [[730, 1090], [270, 2290], [300, 870], [530, 1840], [640, 1190], [490, 1350]] as const;
  for (let v = 0; v < voices; v++) {
    const pitch = rng.range(95, 230);
    let t = rng.range(0, 2);
    while (t < seconds) {
      // A phrase of syllables, then a pause.
      const syllables = rng.int(3, 12);
      for (let s = 0; s < syllables; s++) {
        const len = rng.range(0.09, 0.24);
        const n = Math.round(len * SR);
        const src = new Float32Array(n);
        const f0 = pitch * rng.range(0.9, 1.15);
        for (let i = 0; i < n; i++) src[i] = ((((f0 * (1 + 0.04 * Math.sin(i / 900))) * i) / SR) % 1) * 2 - 1 + (rng.next() - 0.5) * 0.3;
        const [f1, f2] = rng.pick(VOWELS);
        const a = biquad(Float32Array.from(src), 'bandpass', f1, 6);
        const b = biquad(Float32Array.from(src), 'bandpass', f2, 8);
        const syl = new Float32Array(n);
        for (let i = 0; i < n; i++) syl[i] = (a[i]! + 0.6 * b[i]!) * Math.sin((Math.PI * i) / n);
        buf.add(t, syl, 0.7);
        t += len + rng.range(0.01, 0.06);
      }
      if (rng.next() < 0.12) {
        // A short laugh: "ha ha ha".
        for (let k = 0; k < 4; k++) {
          const n = Math.round(0.11 * SR);
          const src = new Float32Array(n);
          for (let i = 0; i < n; i++) src[i] = (rng.next() - 0.5) * Math.sin((Math.PI * i) / n);
          buf.add(t + k * 0.16, biquad(src, 'bandpass', 900 + pitch, 2), 1.4);
        }
        t += 0.8;
      }
      t += rng.range(0.6, 3.5) * (voices > 2 ? 1 : 0.6);
    }
  }
  biquad(buf.data, 'highpass', 90, 0.7);
  return { channels: [buf.data], loop: { start: 0, end: seconds } };
}

/** Campfire: low rumble plus random crackles and pops. */
export function fireCrackle(seed: string, seconds: number): Rendered {
  const rng = new Rng(seed);
  const buf = new LoopBuffer(seconds);
  const rumble = biquad(noise(rng, seconds), 'lowpass', 180, 0.7);
  buf.add(0, rumble, 0.5);
  for (let t = 0; t < seconds; t += rng.range(0.01, 0.25)) {
    const big = rng.next() < 0.1;
    const n = Math.round((big ? 0.03 : 0.006) * SR);
    const c = envelope(noise(rng, n / SR), 0.0002, big ? 0.008 : 0.0015);
    buf.add(t, biquad(c, 'highpass', big ? 900 : 2500, 0.7), big ? rng.range(0.8, 1.4) : rng.range(0.1, 0.6));
  }
  return { channels: [buf.data], loop: { start: 0, end: seconds } };
}

/** One cricket: short trains of pulses around 4.5 kHz, in a slightly uneven rhythm. */
function addCricket(buf: LoopBuffer, rng: Rng, gain: number): void {
  const freq = rng.range(4000, 5000);
  const pulses = rng.int(3, 5);
  const every = rng.range(0.55, 1);
  const n = Math.round(0.016 * SR);
  const pulse = new Float32Array(n);
  for (let i = 0; i < n; i++) pulse[i] = Math.sin((2 * Math.PI * freq * i) / SR) * Math.sin((Math.PI * i) / n) ** 2;
  for (let t = rng.range(0, every); t < buf.seconds; t += every * rng.range(0.92, 1.08)) {
    if (rng.next() < 0.08) t += rng.range(0.5, 2); // it pauses now and then
    for (let k = 0; k < pulses; k++) buf.add(t + k * 0.034, pulse, gain * (0.7 + (0.3 * k) / pulses));
  }
}

export function cricket(seed: string, seconds: number): Rendered {
  const buf = new LoopBuffer(seconds);
  addCricket(buf, new Rng(seed), 1);
  return { channels: [buf.data], loop: { start: 0, end: seconds } };
}

/** A few falling or rising whistles. */
function addBird(buf: LoopBuffer, rng: Rng, gain: number): void {
  const base = rng.range(2200, 4200);
  const notes = rng.int(2, 6);
  for (let t = rng.range(0, 3); t < buf.seconds; t += rng.range(2.5, 6)) {
    for (let k = 0; k < notes; k++) {
      const len = rng.range(0.07, 0.16);
      const from = base * rng.range(0.9, 1.2);
      const to = from * rng.range(0.8, 1.25);
      const n = Math.round(len * SR);
      const out = new Float32Array(n);
      let phase = 0;
      for (let i = 0; i < n; i++) {
        phase += (2 * Math.PI * (from + ((to - from) * i) / n)) / SR;
        out[i] = Math.sin(phase) * Math.sin((Math.PI * i) / n);
      }
      buf.add(t + k * 0.19, out, gain);
    }
  }
}

/** Wind in grass: soft noise that swells slowly. The end is crossfaded into the start, so it loops cleanly. */
function wind(rng: Rng, seconds: number, cutoff: number): Float32Array {
  const fade = 1;
  const x = biquad(biquad(noise(rng, seconds + fade), 'lowpass', cutoff, 0.6), 'highpass', 90, 0.7);
  const n = Math.round(seconds * SR);
  const f = Math.round(fade * SR);
  const a = rng.range(0, 6);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = i < f ? x[i]! * Math.sin(((i / f) * Math.PI) / 2) + x[n + i]! * Math.cos(((i / f) * Math.PI) / 2) : x[i]!;
    const p = (2 * Math.PI * i) / n;
    out[i] = v * (0.7 + 0.2 * Math.sin(p + a) + 0.1 * Math.sin(3 * p + 2 * a));
  }
  return out;
}

export type AmbiencePhase = 'dawn' | 'day' | 'dusk' | 'night';

/** What's in each stereo bed: levels of wind and far-off voices, number of voices, crickets and birds per side. */
const BEDS: Record<AmbiencePhase, { wind: number; cutoff: number; crowd: number; voices: number; crickets: number; birds: number }> = {
  dawn: { wind: 0.25, cutoff: 700, crowd: 0, voices: 0, crickets: 1, birds: 4 },
  day: { wind: 0.4, cutoff: 900, crowd: 1, voices: 9, crickets: 0, birds: 1 },
  dusk: { wind: 0.3, cutoff: 700, crowd: 0.7, voices: 6, crickets: 3, birds: 0 },
  night: { wind: 0.2, cutoff: 500, crowd: 0.3, voices: 2, crickets: 7, birds: 0 },
};

/** A stereo ambience bed. The sides share nothing, so it sounds wide. */
export function ambience(seed: string, phase: AmbiencePhase, seconds: number): Rendered {
  const b = BEDS[phase];
  const side = (s: string) => {
    const rng = new Rng(s);
    const buf = new LoopBuffer(seconds);
    buf.add(0, wind(rng, seconds, b.cutoff), b.wind);
    // Far away: only the lower part of the voices is left.
    if (b.voices > 0) buf.add(0, biquad(chatter(`${s}/voices`, b.voices, seconds).channels[0]!, 'lowpass', 900, 0.7), b.crowd * 0.25);
    for (let k = 0; k < b.crickets; k++) addCricket(buf, rng, rng.range(0.003, 0.008)); // far off: the ones nearby are map sounds
    for (let k = 0; k < b.birds; k++) addBird(buf, rng, rng.range(0.03, 0.1));
    return buf.data;
  };
  return { channels: [side(`${seed}/L`), side(`${seed}/R`)], loop: { start: 0, end: seconds } };
}

/** Short click + blip for test tones. */
export function testClick(): Rendered {
  const n = Math.round(0.25 * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    out[i] = (i < 48 ? 1 - i / 48 : 0) + Math.sin(2 * Math.PI * 1000 * t) * Math.exp(-t / 0.04) * 0.6;
  }
  return { channels: [out], loop: { start: 0, end: n / SR } };
}

export { SR };
