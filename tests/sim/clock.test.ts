import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng.ts';
import { parseFestivalTime } from '../../src/content/time.ts';
import { createAnchor, festivalTimeAt, jumpBy, rampTo, scaleAt, type ClockAnchor } from '../../src/sim/clock.ts';
import { LocalSink, Sim } from '../../src/sim/index.ts';

const DT = 1 / 30;

describe('clock maths', () => {
  it('accumulates scale × dt', () => {
    const a = createAnchor(100, 0, 24);
    expect(festivalTimeAt(a, 10)).toBe(100 + 240);
  });

  it('a linear ramp integrates exactly (trapezoid)', () => {
    const a = rampTo(createAnchor(0, 0, 1), 0, 101, 2); // 1 → 101 over 2 s
    expect(festivalTimeAt(a, 2)).toBeCloseTo((1 + 101) / 2 * 2, 9);
    expect(festivalTimeAt(a, 3)).toBeCloseTo(102 + 101, 9);
    expect(scaleAt(a, 1)).toBeCloseTo(51, 9);
  });

  it('a mid-ramp change starts from the current scale and time (no jump)', () => {
    const a = rampTo(createAnchor(0, 0, 1), 0, 101, 2);
    const b = rampTo(a, 1, 0, 1);
    expect(b.scale0).toBeCloseTo(51, 9);
    expect(festivalTimeAt(b, 1)).toBeCloseTo(festivalTimeAt(a, 1), 9);
  });

  it('jumpBy moves time by exactly the given seconds', () => {
    const a = createAnchor(1000, 5, 24);
    expect(festivalTimeAt(jumpBy(a, 7, 3600), 7)).toBe(1000 + 48 + 3600);
  });
});

describe('clock in the sim', () => {
  const makeSim = () => {
    const sink = new LocalSink();
    const sim = new Sim({ seed: 1, spawn: { x: 0, y: 0, z: 0 }, clock: { start: parseFestivalTime('Sat 19:00'), scale: 24, maxScale: 3600 } }, sink);
    return { sim, sink };
  };

  it('M3 AC: random scale changes and ramps never make festival time jump or run backwards; anchors reproduce the clock', () => {
    const { sim, sink } = makeSim();
    const rng = new Rng('clock');
    let latest: ClockAnchor = { ...sim.state.clock };
    let prev = sim.festivalTime;
    for (let i = 0; i < 6000; i++) {
      if (rng.next() < 0.03) sink.push({ type: 'setTimeScale', scale: rng.pick([0, 1, 24, 60, 600, 3600]), rampSeconds: rng.pick([0, 0.2, 1, 3]) });
      if (i % 1000 === 500) sink.push({ type: 'setPaused', paused: true });
      if (i % 1000 === 560) sink.push({ type: 'setPaused', paused: false });
      sim.tick(DT);
      for (const e of sim.events.drain()) if (e.type === 'clockAnchor') latest = e.anchor;
      const now = sim.festivalTime;
      expect(now).toBeGreaterThanOrEqual(prev);
      expect(now - prev).toBeLessThanOrEqual(3600 * DT + 1e-6);
      // Time derived from the latest broadcast anchor equals the clock, also mid-ramp.
      expect(festivalTimeAt(latest, sim.state.simTime)).toBeCloseTo(now, 6);
      prev = now;
    }
  });

  it('scale 0 pauses festival time; scale is capped at max_scale', () => {
    const { sim, sink } = makeSim();
    sink.push({ type: 'setTimeScale', scale: 0, rampSeconds: 0 });
    sim.tick(DT);
    const t = sim.festivalTime;
    for (let i = 0; i < 30; i++) sim.tick(DT);
    expect(sim.festivalTime).toBe(t);
    sink.push({ type: 'setTimeScale', scale: 1e9, rampSeconds: 0 });
    sim.tick(DT);
    expect(sim.state.clock.scale1).toBe(3600);
  });

  it('rejects invalid scale commands', () => {
    const { sim, sink } = makeSim();
    const id = sink.push({ type: 'setTimeScale', scale: -1, rampSeconds: 0 });
    sim.tick(DT);
    expect(sim.events.drain()).toContainEqual({ type: 'ack', ack: { id, status: 'rejected', reason: 'invalid time scale' } });
  });

  it('festival time freezes while the sim is paused (Esc)', () => {
    const { sim, sink } = makeSim();
    sink.push({ type: 'setPaused', paused: true });
    sim.tick(DT);
    const t = sim.festivalTime;
    for (let i = 0; i < 30; i++) sim.tick(DT);
    expect(sim.festivalTime).toBe(t);
  });

  it('snapshot carries the festival time', () => {
    const { sim } = makeSim();
    sim.tick(DT);
    expect(sim.current.festivalTime).toBeCloseTo(parseFestivalTime('Sat 19:00') + 24 * DT, 9);
  });
});
