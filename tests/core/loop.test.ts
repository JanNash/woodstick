import { describe, expect, it } from 'vitest';
import { FixedLoop } from '../../src/core/loop.ts';

function runFrames(fps: number, seconds: number): number {
  let ticks = 0;
  const loop = new FixedLoop({ tickRate: 30, maxTicksPerFrame: 5 }, () => ticks++);
  const frames = Math.round(fps * seconds);
  for (let i = 0; i < frames; i++) loop.advance(1 / fps);
  return ticks;
}

describe('FixedLoop', () => {
  it.each([20, 60, 144])('1 s of frames at %i fps produces 30 ± 1 ticks', (fps) => {
    expect(Math.abs(runFrames(fps, 1) - 30)).toBeLessThanOrEqual(1);
  });

  it('stays exact over a long run (no drift)', () => {
    expect(Math.abs(runFrames(144, 60) - 1800)).toBeLessThanOrEqual(1);
  });

  it('clamps a huge frame to maxTicksPerFrame and drops the backlog', () => {
    let ticks = 0;
    const loop = new FixedLoop({ tickRate: 30, maxTicksPerFrame: 5 }, () => ticks++);
    const r = loop.advance(10);
    expect(r.ticks).toBe(5);
    expect(r.dropped).toBeGreaterThan(9);
    // Next normal frame does not replay the dropped backlog.
    const r2 = loop.advance(1 / 60);
    expect(r2.ticks).toBeLessThanOrEqual(1);
  });

  it('alpha is in [0, 1)', () => {
    const loop = new FixedLoop({ tickRate: 30, maxTicksPerFrame: 5 }, () => {});
    for (let i = 0; i < 500; i++) {
      const { alpha } = loop.advance(0.007 + (i % 7) * 0.003);
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThan(1);
    }
  });

  it('ignores negative and NaN dt', () => {
    let ticks = 0;
    const loop = new FixedLoop({ tickRate: 30, maxTicksPerFrame: 5 }, () => ticks++);
    loop.advance(-1);
    loop.advance(Number.NaN);
    expect(ticks).toBe(0);
  });
});
