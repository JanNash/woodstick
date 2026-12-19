import { describe, expect, it } from 'vitest';
import { Fades } from '../../src/audio/fades.ts';

describe('Fades', () => {
  it('starts at the first state, then eases over the fade time', () => {
    const f = new Fades(2);
    expect(f.level('a', true)).toBe(1);
    expect(f.level('b', false)).toBe(0);
    f.tick(1);
    expect(f.level('a', false)).toBeCloseTo(Math.SQRT1_2);
    f.tick(1);
    expect(f.level('a', false)).toBeCloseTo(0);
    f.tick(0.5);
    expect(f.level('a', true)).toBeCloseTo(Math.sin(Math.PI / 8));
  });
});
