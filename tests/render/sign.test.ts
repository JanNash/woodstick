import { describe, expect, it } from 'vitest';
import { signLines } from '../../src/render/stage/sign.ts';

describe('sign lettering', () => {
  it('short names stay on one line', () => {
    expect(signLines('The Whom')).toEqual(['The Whom']);
    expect(signLines('Molehill')).toEqual(['Molehill']);
  });
  it('long names break at words into even lines (at most 3)', () => {
    const lines = signLines('Janis Jopler & the Kosmic Blooze Band');
    expect(lines.join(' ')).toBe('Janis Jopler & the Kosmic Blooze Band');
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.length).toBeGreaterThan(1);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(20);
  });
  it('a single long word is not split', () => {
    expect(signLines('Supercalifragilistic')).toEqual(['Supercalifragilistic']);
  });
});
