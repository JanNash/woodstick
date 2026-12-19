import { describe, expect, it } from 'vitest';
import { attentionOffsets, attentionTarget, attentionWeight, smoothAttention, stepDucks, type AttentionConfig } from '../../src/audio/attention.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

const { registry } = await loadContentFromDisk();
const cfg = registry.config!.audio.attention as AttentionConfig;
const at = (x: number, z: number) => ({ x, y: 0, z });
const north = { x: 0, y: 0, z: -1 };

describe('attention focus (plan §0.14)', () => {
  it('is full when close and facing, fades with distance and angle', () => {
    expect(attentionWeight(at(0, 0), north, at(0, -2), cfg)).toBeCloseTo(1);
    expect(attentionWeight(at(0, 0), north, at(0, -12), cfg)).toBe(0);
    expect(attentionWeight(at(0, 0), north, at(0, 5), cfg)).toBe(0); // behind
    const side = attentionWeight(at(0, 0), north, at(-2, -2), cfg); // 45° off
    expect(side).toBeGreaterThan(0);
    expect(side).toBeLessThan(0.5);
  });

  it('never increases as you walk away or turn away', () => {
    let prev = Infinity;
    for (let d = 0.5; d < 12; d += 0.25) {
      const w = attentionWeight(at(0, 0), north, at(0, -d), cfg);
      expect(w).toBeLessThanOrEqual(prev + 1e-12);
      prev = w;
    }
    prev = Infinity;
    for (let deg = 0; deg <= 180; deg += 2) {
      const r = (deg * Math.PI) / 180;
      const w = attentionWeight(at(0, 0), north, at(-4 * Math.sin(r), -4 * Math.cos(r)), cfg);
      expect(w).toBeLessThanOrEqual(prev + 1e-12);
      prev = w;
    }
  });

  it('only holder categories take focus; the strongest wins', () => {
    const t = attentionTarget(at(0, 0), north, [
      { id: 'stage', category: 'stage', pos: at(0, -2) },
      { id: 'fire', category: 'ambienceSpot', pos: at(0, -1) },
      { id: 'chat', category: 'voices', pos: at(1, -6) },
      { id: 'guitar', category: 'music', pos: at(0, -4) },
    ], cfg);
    expect(t.focusId).toBe('guitar');
  });

  it('ducks the stage (gain + lowpass) and other music/voices; never the focus or ambience', () => {
    expect(attentionOffsets('stage', false, 1, cfg)).toEqual({ db: -7, cutoff: 5000 });
    expect(attentionOffsets('stage', false, 0.5, cfg).cutoff).toBeCloseTo(10000, 0);
    expect(attentionOffsets('music', false, 1, cfg).db).toBe(-3);
    expect(attentionOffsets('music', true, 1, cfg)).toEqual({ db: 0, cutoff: 20000 });
    expect(attentionOffsets('ambienceSpot', false, 1, cfg)).toEqual({ db: 0, cutoff: 20000 });
  });

  it('smoothing approaches the target with time constant tau', () => {
    expect(smoothAttention(0, 1, 0.5, 0.5)).toBeCloseTo(1 - Math.exp(-1));
    let a = 0;
    for (let i = 0; i < 300; i++) a = smoothAttention(a, 1, 1 / 60, 0.5);
    expect(a).toBeGreaterThan(0.99);
  });
});

describe('focus handover (review M3)', () => {
  it('moving focus between two sources changes each duck smoothly (< 0.5 dB per 16 ms frame)', () => {
    const ducks = new Map<string, number>();
    const ids = ['a', 'b'];
    const dbOf = (id: string) => attentionOffsets('music', false, ducks.get(id) ?? 0, cfg).db;
    for (let i = 0; i < 200; i++) stepDucks(ducks, ids, 'a', 1, 1 / 60, cfg.tau);
    expect(dbOf('a')).toBeCloseTo(0);
    expect(dbOf('b')).toBeCloseTo(-3, 1);
    let pa = dbOf('a'), pb = dbOf('b');
    for (let i = 0; i < 200; i++) {
      stepDucks(ducks, ids, 'b', 1, 1 / 60, cfg.tau);
      expect(Math.abs(dbOf('a') - pa)).toBeLessThan(0.5);
      expect(Math.abs(dbOf('b') - pb)).toBeLessThan(0.5);
      pa = dbOf('a');
      pb = dbOf('b');
    }
    expect(dbOf('a')).toBeCloseTo(-3, 1);
    expect(dbOf('b')).toBeCloseTo(0, 1);
  });
});
