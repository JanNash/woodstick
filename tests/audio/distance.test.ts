import { describe, expect, it } from 'vitest';
import { AIR_Q_DB, airCutoff, delayChange, distanceGain, epochFor, gainToDb, loopOffset, propagationDelay, reverbSend, type CategoryCurve } from '../../src/audio/distance.ts';
import { selectVoices } from '../../src/audio/voices.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

const { registry } = await loadContentFromDisk();
const cats = registry.config!.audio.categories as Record<string, CategoryCurve>;

describe('distance curves (plan §3.3)', () => {
  // Reference values computed by hand from the §3.3 formulas and base config.
  it.each([
    ['music', 2, 0, 20000 / (1 + 2 / 35)],
    ['music', 5, -7.96, 20000 / (1 + 5 / 35)],
    ['music', 40, -26.02, 20000 / (1 + 40 / 35)],
    ['stage', 20, 0, 20000 / (1 + 20 / 120)],
    ['stage', 150, -15.87, 8888.9],
    ['stage', 300, -21.73, 5714.3],
    ['stage', 5000, -30, 1500],
    ['voices', 10, -22.67, 20000 / (1 + 10 / 25)],
    ['ambienceSpot', 1, 0, 20000 / (1 + 1 / 20)],
  ] as const)('%s at %d m: %f dB, cutoff %f Hz', (cat, d, db, hz) => {
    const c = cats[cat]!;
    expect(gainToDb(distanceGain(d, c))).toBeCloseTo(db, 1);
    expect(airCutoff(d, c)).toBeCloseTo(hz, -1);
  });

  it('§3.3 sanity check: at the reference spot the guitar is ~4 dB above the stage and brighter', () => {
    const guitar = -20 + gainToDb(distanceGain(5, cats.music!));
    const stage = -16 + gainToDb(distanceGain(150, cats.stage!));
    expect(guitar - stage).toBeGreaterThan(3);
    expect(guitar - stage).toBeLessThan(5);
    expect(airCutoff(150, cats.stage!)).toBeLessThan(airCutoff(5, cats.music!));
    expect(reverbSend(150, cats.stage!)).toBeGreaterThan(reverbSend(5, cats.music!));
  });

  it.each(Object.keys(cats))('%s: gain and cutoff never increase with distance; send never decreases', (cat) => {
    const c = cats[cat]!;
    let g = Infinity, f = Infinity, s = -Infinity;
    for (let d = 0; d <= c.max_distance * 2; d += c.max_distance / 500) {
      const [gi, fi, si] = [distanceGain(d, c), airCutoff(d, c), reverbSend(d, c)];
      expect(gi).toBeLessThanOrEqual(g);
      expect(fi).toBeLessThanOrEqual(f);
      expect(si).toBeGreaterThanOrEqual(s);
      expect(gi).toBeGreaterThan(0);
      [g, f, s] = [gi, fi, si];
    }
  });

  it('distance gain is strictly decreasing past ref until the floor', () => {
    const c = cats.music!;
    expect(distanceGain(10, c)).toBeLessThan(distanceGain(9, c));
    expect(distanceGain(1, c)).toBe(1);
  });

  it('sfx has no air filter; every category is delayed by distance unless it opts out', () => {
    expect(airCutoff(14, cats.sfx!)).toBe(20000);
    expect(propagationDelay(343, cats.stage!)).toBeCloseTo(1, 6);
    expect(propagationDelay(34.3, cats.music!)).toBeCloseTo(0.1, 6);
    expect(propagationDelay(50, { ...cats.music!, propagation: false })).toBe(0);
  });
});

describe('loop offset (clock-anchored loops, §3.7)', () => {
  it('wraps within [loopStart, loopEnd)', () => {
    expect(loopOffset(0, 0, 0, 10)).toBe(0);
    expect(loopOffset(25, 0, 0, 10)).toBeCloseTo(5);
    expect(loopOffset(12, 2, 1, 5)).toBeCloseTo(3); // (12-2) mod 4 = 2 → 1+2
    expect(loopOffset(-1, 0, 0, 10)).toBeCloseTo(9);
    for (let t = -50; t < 50; t += 0.37) {
      const o = loopOffset(t, 3, 2, 7);
      expect(o).toBeGreaterThanOrEqual(2);
      expect(o).toBeLessThan(7);
    }
  });
  it('two sources with the same epoch are in step regardless of when they start', () => {
    expect(loopOffset(100.25, 0, 0, 20.8696)).toBeCloseTo(loopOffset(100.25 + 20.8696 * 3, 0, 0, 20.8696), 6);
  });
});

describe('voice selection (§3.7)', () => {
  const v = (id: string, distance: number, gainDb: number, active = false, maxDistance = 60) => ({ id, distance, gainDb, active, maxDistance });
  it('keeps the loudest N audible, in-range sources', () => {
    const sel = selectVoices([v('a', 5, -10), v('b', 70, -5), v('c', 10, -65), v('d', 20, -20), v('e', 30, -30)], 2);
    expect([...sel].sort()).toEqual(['a', 'd']);
  });
  it('hysteresis: an active source just past maxDistance keeps its voice; an inactive one does not start', () => {
    expect(selectVoices([v('a', 61, -20, true)], 4).has('a')).toBe(true);
    expect(selectVoices([v('a', 61, -20, false)], 4).has('a')).toBe(false);
  });
  it('an active source wins a near-tie against a new one', () => {
    const sel = selectVoices([v('old', 10, -21, true), v('new', 10, -20, false)], 1);
    expect([...sel]).toEqual(['old']);
  });
});

describe('review A2–A4 helpers', () => {
  it('air filter Q is Butterworth in dB (−3 dB at the cutoff)', () => {
    expect(10 ** (AIR_Q_DB / 20)).toBeCloseTo(Math.SQRT1_2, 4);
  });
  it('a delay jump over 20 ms snaps; walking-speed changes glide', () => {
    expect(delayChange(0.4, 0.43)).toBe('snap');
    expect(delayChange(0.4, 0.4 + 3.5 / 30 / 343)).toBe('smooth');
  });
  it('loop epochs: same key → same phase, different keys → different phase', () => {
    expect(epochFor('festival_hill/fire_1')).toBe(epochFor('festival_hill/fire_1'));
    const a = loopOffset(100, epochFor('festival_hill/fire_1'), 0, 12);
    const b = loopOffset(100, epochFor('festival_hill/fire_2'), 0, 12);
    expect(Math.abs(a - b)).toBeGreaterThan(0.05);
    expect(epochFor('x')).toBeGreaterThanOrEqual(0);
    expect(epochFor('x')).toBeLessThan(3600);
  });
});

describe('limitDelayRate (G-mode Doppler cap)', () => {
  it('moves at most maxRate·dt towards the target, and reaches a close one', async () => {
    const { limitDelayRate } = await import('../../src/audio/distance.ts');
    expect(limitDelayRate(0.1, 0.2, 1 / 60, 0.015)).toBeCloseTo(0.1 + 0.015 / 60, 9);
    expect(limitDelayRate(0.2, 0.1, 1 / 60, 0.015)).toBeCloseTo(0.2 - 0.015 / 60, 9);
    expect(limitDelayRate(0.1, 0.10001, 1 / 60, 0.015)).toBe(0.10001);
    expect(limitDelayRate(0.1, 0.2, -1, 0.015)).toBe(0.1);
  });
});
