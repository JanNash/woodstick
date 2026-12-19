import { describe, expect, it } from 'vitest';
import { parseFestivalTime as t } from '../../src/content/time.ts';
import { moonIllumination, moonPhase, moonPosition, phaseWeights, sunPosition, dominantPhase } from '../../src/sim/sun.ts';

describe('sun model (Bethel, mid-August 1969)', () => {
  it('M3 AC: Saturday 12:00 → elevation above 50°', () => {
    expect(sunPosition(t('Sat 12:00')).elevation).toBeGreaterThan(50);
  });

  it('M3 AC: Saturday 22:00 → below the horizon', () => {
    expect(sunPosition(t('Sat 22:00')).elevation).toBeLessThan(0);
  });

  it('peaks between 12:50 and 13:15 EDT (solar noon at 74.9°W)', () => {
    let best = 0;
    let bestEl = -90;
    for (let s = t('Sat 11:00'); s <= t('Sat 15:00'); s += 60) {
      const e = sunPosition(s).elevation;
      if (e > bestEl) { bestEl = e; best = s; }
    }
    expect(best).toBeGreaterThanOrEqual(t('Sat 12:50'));
    expect(best).toBeLessThanOrEqual(t('Sat 13:15'));
    expect(bestEl).toBeGreaterThan(58);
    expect(bestEl).toBeLessThan(65);
  });

  it('sunset Sat ≈ 19:58 and sunrise Sun ≈ 06:10 (docs/history.md §3) within 5 min', () => {
    const crossing = (from: string, to: string) => {
      for (let s = t(from); s <= t(to); s += 30) {
        const a = sunPosition(s).elevation + 0.833;
        const b = sunPosition(s + 30).elevation + 0.833;
        if (Math.sign(a) !== Math.sign(b)) return s;
      }
      return NaN;
    };
    expect(Math.abs(crossing('Sat 19:00', 'Sat 21:00') - t('Sat 19:58'))).toBeLessThanOrEqual(300);
    expect(Math.abs(crossing('Sun 05:00', 'Sun 07:00') - t('Sun 06:10'))).toBeLessThanOrEqual(300);
  });

  it('sun sets in the west-northwest and rises in the east-northeast', () => {
    const set = sunPosition(t('Sat 19:58')).azimuth;
    const rise = sunPosition(t('Sun 06:10')).azimuth;
    expect(set).toBeGreaterThan(270);
    expect(set).toBeLessThan(310);
    expect(rise).toBeGreaterThan(50);
    expect(rise).toBeLessThan(90);
  });
});

describe('phases', () => {
  it('M3 AC: weights are non-negative and always sum to 1', () => {
    for (let s = t('Fri 00:00'); s < t('Mon 12:00'); s += 120) {
      const w = phaseWeights(s);
      for (const v of Object.values(w)) expect(v).toBeGreaterThanOrEqual(0);
      expect(w.dawn + w.day + w.dusk + w.night).toBeCloseTo(1, 9);
    }
  });

  it('weights change smoothly (no pops) minute to minute', () => {
    let prev = phaseWeights(t('Sat 00:00'));
    for (let s = t('Sat 00:01'); s < t('Sun 00:00'); s += 60) {
      const w = phaseWeights(s);
      for (const k of ['dawn', 'day', 'dusk', 'night'] as const) expect(Math.abs(w[k] - prev[k])).toBeLessThan(0.05);
      prev = w;
    }
  });

  it('labels: 13:00 day, 20:15 dusk, 23:00 night, 05:45 dawn', () => {
    expect(dominantPhase(phaseWeights(t('Sat 13:00')))).toBe('day');
    expect(dominantPhase(phaseWeights(t('Sat 20:15')))).toBe('dusk');
    expect(dominantPhase(phaseWeights(t('Sat 23:00')))).toBe('night');
    expect(dominantPhase(phaseWeights(t('Sun 05:45')))).toBe('dawn');
  });
});

describe('moon', () => {
  it('is a thin waxing crescent on Saturday evening and below the horizon after midnight', () => {
    const p = moonPhase(t('Sat 20:00'));
    expect(p).toBeGreaterThan(0.1);
    expect(p).toBeLessThan(0.15);
    const lit = moonIllumination(p);
    expect(lit).toBeGreaterThan(0.1);
    expect(lit).toBeLessThan(0.25);
    expect(moonPosition(t('Sat 20:00')).elevation).toBeGreaterThan(0);
    expect(moonPosition(t('Sun 00:30')).elevation).toBeLessThan(0);
    // Real moonset ≈ 21:30 (history §3); the simple model must set within an hour of it.
    expect(moonPosition(t('Sat 20:30')).elevation).toBeGreaterThan(0);
    expect(moonPosition(t('Sat 22:30')).elevation).toBeLessThan(0);
  });
});
