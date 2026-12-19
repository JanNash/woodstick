import { describe, expect, it } from 'vitest';
import { StageMix } from '../../src/audio/stageMix.ts';

describe('StageMix (plan M6 stage crossfade)', () => {
  it('starts at the current state without a fade-in', () => {
    const m = new StageMix(3);
    m.update(1 / 60, 'act_a', 'act');
    expect(m.level('act_a')).toBe(1);
    expect(m.phaseLevel('act')).toBe(1);
    expect(m.phaseLevel('changeover')).toBe(0);
  });
  it('crossfades two loops over 3 s at constant power', () => {
    const m = new StageMix(3);
    m.update(0, 'act_a', 'act');
    for (let i = 1; i <= 180; i++) {
      m.update(1 / 60, 'tuning', 'changeover');
      const a = m.level('act_a'), b = m.level('tuning');
      expect(a * a + b * b).toBeCloseTo(1, 6);
      if (i === 90) expect(a).toBeCloseTo(Math.SQRT1_2, 2);
    }
    expect(m.level('act_a')).toBeCloseTo(0, 6);
    expect(m.level('tuning')).toBeCloseTo(1, 6);
    expect(m.phaseLevel('changeover')).toBeCloseTo(1, 6);
  });
  it('a closed stage fades everything out; unknown loops are silent', () => {
    const m = new StageMix(3);
    m.update(0, 'act_a', 'act');
    for (let i = 0; i < 200; i++) m.update(1 / 60, null, 'closed');
    expect(m.level('act_a')).toBe(0);
    expect(m.level('never')).toBe(0);
  });
});
