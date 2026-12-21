import { describe, expect, it } from 'vitest';
import { pickTarget, rayCapsule, type TargetCapsule } from '../../src/dialogue/targeting.ts';

const eye = { x: 0, y: 1.62, z: 0 };
const ahead = { x: 0, y: 0, z: -1 };
const npc = (id: string, z: number, x = 0, height = 1.7): TargetCapsule => ({ id, base: { x, y: 0, z }, height, radius: 0.35 });

describe('look-at targeting (M8)', () => {
  it('hits a figure straight ahead, misses one off to the side or behind', () => {
    expect(rayCapsule(eye, ahead, npc('a', -2))).toBeCloseTo(2, 5);
    expect(rayCapsule(eye, ahead, npc('a', -2, 1))).toBeNull();
    expect(rayCapsule(eye, ahead, npc('a', 2))).toBeNull();
  });

  it('looking over the head of a short or seated figure misses; looking down at it hits', () => {
    const seated = npc('s', -2, 0, 1.1);
    expect(rayCapsule(eye, ahead, seated)).toBeNull();
    const down = { x: 0, y: -0.3, z: -1 };
    const l = Math.hypot(down.y, down.z);
    expect(rayCapsule(eye, { x: 0, y: down.y / l, z: down.z / l }, seated)).not.toBeNull();
  });

  it('picks the nearest hit within the range', () => {
    expect(pickTarget(eye, ahead, [npc('far', -2.8), npc('near', -1.5)], 3)).toEqual({ id: 'near', distance: expect.closeTo(1.5, 5) });
    expect(pickTarget(eye, ahead, [npc('far', -4)], 3)).toBeNull();
  });
});
