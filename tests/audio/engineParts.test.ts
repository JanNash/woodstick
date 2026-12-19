import { describe, expect, it } from 'vitest';
import { codecOrder } from '../../src/audio/assets.ts';
import { busFor } from '../../src/audio/engine.ts';
import { makeImpulseResponse } from '../../src/audio/reverbIr.ts';

describe('codec selection (plan §6.2)', () => {
  const all = { opus: 'a.ogg', aac: 'a.m4a', wav: 'a.wav' };
  it('prefers Opus, then AAC, then WAV, and keeps the others as fallbacks', () => {
    expect(codecOrder(all, true, true)).toEqual(['opus', 'aac', 'wav']);
    expect(codecOrder(all, false, true)).toEqual(['aac', 'wav', 'opus']);
    expect(codecOrder({ opus: 'a.ogg', aac: 'a.m4a' }, false, false)).toEqual(['opus', 'aac']);
    expect(codecOrder({ wav: 'a.wav' }, true, true)).toEqual(['wav']);
  });
});

describe('bus routing', () => {
  it('maps categories to buses', () => {
    expect(busFor('ambienceSpot')).toBe('ambience');
    expect(busFor('stage')).toBe('stage');
    expect(busFor('music')).toBe('music');
  });
});

describe('procedural reverb IR (plan §3.4)', () => {
  const [l, r] = makeImpulseResponse(48000, 1.2, [43, 61, 88], 'hillside');
  it('is the decay length, finite, seeded and decorrelated', () => {
    expect(l.length).toBe(57600);
    expect([...l, ...r].every(Number.isFinite)).toBe(true);
    const [l2] = makeImpulseResponse(48000, 1.2, [43, 61, 88], 'hillside');
    expect(l2).toEqual(l);
    let dot = 0, el = 0, er = 0;
    for (let i = 0; i < l.length; i++) { dot += l[i]! * r[i]!; el += l[i]! ** 2; er += r[i]! ** 2; }
    expect(Math.abs(dot / Math.sqrt(el * er))).toBeLessThan(0.3);
  });
  it('decays: the last 100 ms carry far less energy than 50–150 ms', () => {
    const energy = (a: number, b: number) => { let s = 0; for (let i = Math.round(a * 48000); i < Math.round(b * 48000); i++) s += l[i]! ** 2; return s; };
    expect(10 * Math.log10(energy(1.1, 1.2) / energy(0.05, 0.15))).toBeLessThan(-40);
  });
  it('has the early reflections', () => {
    expect(Math.abs(l[Math.round(0.043 * 48000)]!)).toBeGreaterThan(0.3);
  });
});
