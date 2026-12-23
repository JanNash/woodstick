import { describe, expect, it } from 'vitest';
import { phaseLevelOf } from '../../src/app/audioSources.ts';
import { PHASES, phaseWeights } from '../../src/sim/sun.ts';

describe('day and night ambience (plan §3.8)', () => {
  it('crossfades at constant power all day', () => {
    for (let t = 0; t < 86400; t += 600) {
      const w = phaseWeights(t);
      expect(PHASES.reduce((s, p) => s + phaseLevelOf([p], w) ** 2, 0)).toBeCloseTo(1, 6);
    }
  });
  it('has crickets at midnight and none at noon', () => {
    expect(phaseLevelOf(['dusk', 'night'], phaseWeights(0))).toBeCloseTo(1, 6);
    expect(phaseLevelOf(['dusk', 'night'], phaseWeights(12 * 3600))).toBe(0);
  });
});
