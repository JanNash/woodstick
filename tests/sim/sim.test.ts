import { describe, expect, it } from 'vitest';
import { FixedLoop } from '../../src/core/loop.ts';
import { FLY_SPEED, LocalSink, Sim, type SimEvent } from '../../src/sim/index.ts';

const makeSim = () => {
  const sink = new LocalSink();
  const sim = new Sim({ seed: 1, spawn: { x: 0, y: 0, z: 0 } }, sink);
  return { sink, sim };
};

describe('Sim snapshots', () => {
  it('previous snapshot is a copy: unchanged by later ticks', () => {
    const { sink, sim } = makeSim();
    sink.push({ type: 'move', forward: 0, right: 0, sprint: false, yaw: 0.5, pitch: 0 });
    sim.tick(1 / 30);
    const snap = sim.current;
    const before = JSON.stringify(snap);
    sink.push({ type: 'move', forward: 0, right: 0, sprint: false, yaw: 1.5, pitch: 0.2 });
    sim.tick(1 / 30);
    sim.tick(1 / 30);
    expect(JSON.stringify(snap)).toBe(before);
    expect(sim.previous).not.toBe(sim.current);
    expect(sim.current.player.pos).not.toBe(sim.state.player.pos);
  });
});

describe('Sim commands', () => {
  it('acks every command, applied or rejected, with its id', () => {
    const { sink, sim } = makeSim();
    const a = sink.push({ type: 'move', forward: 1, right: 0, sprint: false, yaw: 0, pitch: 0 });
    const b = sink.push({ type: 'move', forward: Number.NaN, right: 0, sprint: false, yaw: 0, pitch: 0 });
    sim.tick(1 / 30);
    const acks = sim.events.drain().filter((e) => e.type === 'ack');
    expect(acks).toEqual([
      { type: 'ack', ack: { id: a, status: 'applied' } },
      { type: 'ack', ack: { id: b, status: 'rejected', reason: 'non-finite move values' } },
    ]);
  });

  it('processes commands while paused but does not advance time', () => {
    const { sink, sim } = makeSim();
    sink.push({ type: 'setPaused', paused: true });
    sim.tick(1 / 30);
    const t = sim.state.simTime;
    const id = sink.push({ type: 'move', forward: 1, right: 0, sprint: false, yaw: 1, pitch: 0 });
    sim.tick(1 / 30);
    expect(sim.state.simTime).toBe(t);
    expect(sim.state.player.yaw).toBe(1);
    expect(sim.events.drain()).toContainEqual({ type: 'ack', ack: { id, status: 'applied' } });
  });
});

describe('Event delivery', () => {
  it('several ticks in one frame: every event is seen exactly once', () => {
    const { sink, sim } = makeSim();
    const loop = new FixedLoop({ tickRate: 30, maxTicksPerFrame: 5 }, (dt) => {
      sink.push({ type: 'setPaused', paused: sim.state.tick % 2 === 0 });
      sim.tick(dt);
    });
    const seen: SimEvent[] = [];
    const r = loop.advance(5 / 30 + 0.001);
    seen.push(...sim.events.drain());
    expect(r.ticks).toBe(5);
    expect(seen.filter((e) => e.type === 'ack')).toHaveLength(5);
    expect(seen.filter((e) => e.type === 'paused')).toHaveLength(5);
    expect(sim.events.drain()).toHaveLength(0);
  });
});

describe('teleport (debug)', () => {
  it('moves the player in debug builds only, and keeps it out of obstacles', async () => {
    const { Sim, LocalSink } = await import('../../src/sim/index.ts');
    const wall = { kind: 'box' as const, id: 'w', x: 0, z: 0, hw: 2, hd: 2, cos: 1, sin: 0 };
    const make = (debug: boolean) => {
      const sink = new LocalSink();
      const world = { terrain: { heightAt: () => 0, mudAt: () => 0 }, colliders: [wall], bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, movement: { walkSpeed: 1.4, sprintSpeed: 3.5 }, playerRadius: 0.3, npcs: [], places: new Map() };
      const sim = new Sim({ seed: 1, spawn: { x: 10, y: 0, z: 10 }, world, debug }, sink);
      return { sim, sink };
    };
    const off = make(false);
    off.sink.push({ type: 'teleport', x: 20, z: 20, yaw: 1 });
    off.sim.tick(1 / 30);
    expect(off.sim.current.player.pos.x).toBe(10);
    const on = make(true);
    on.sink.push({ type: 'teleport', x: 0, z: 1, yaw: 1 });
    on.sim.tick(1 / 30);
    const p = on.sim.current.player;
    expect(p.yaw).toBe(1);
    expect(Math.max(Math.abs(p.pos.x), Math.abs(p.pos.z))).toBeGreaterThanOrEqual(2);
  });
});

describe('fly mode (debug)', () => {
  const make = (debug: boolean) => {
    const sink = new LocalSink();
    const wall = { kind: 'box' as const, id: 'w', x: 0, z: -5, hw: 5, hd: 0.5, cos: 1, sin: 0 };
    const world = { terrain: { heightAt: () => 0, mudAt: () => 0 }, colliders: [wall], bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, movement: { walkSpeed: 1.4, sprintSpeed: 3.5 }, playerRadius: 0.3, npcs: [], places: new Map() };
    return { sink, sim: new Sim({ seed: 1, spawn: { x: 0, y: 0, z: 0 }, world, debug }, sink) };
  };

  it('is rejected outside debug builds', () => {
    const { sim, sink } = make(false);
    sink.push({ type: 'debugFly', on: true });
    sim.tick(1 / 30);
    expect(sim.current.player.flying).toBe(false);
  });

  it('rises, flies through obstacles, never goes underground, and lands outside them', () => {
    const { sim, sink } = make(true);
    sink.push({ type: 'debugFly', on: true });
    sink.push({ type: 'move', forward: 0, right: 0, sprint: false, yaw: 0, pitch: 0, up: 1 });
    for (let i = 0; i < 30; i++) sim.tick(1 / 30);
    expect(sim.current.player.pos.y).toBeCloseTo(1.4 * FLY_SPEED, 1);
    // Forward (−Z) through the wall at z = −5.
    sink.push({ type: 'move', forward: 1, right: 0, sprint: false, yaw: 0, pitch: 0, up: -1 });
    for (let i = 0; i < 30; i++) sim.tick(1 / 30);
    expect(sim.current.player.pos.z).toBeLessThan(-5);
    expect(sim.current.player.pos.y).toBeCloseTo(0, 6);
    // Hover inside the wall, then land: pushed out of it.
    sink.push({ type: 'teleport', x: 0, z: 0, yaw: 0 });
    sink.push({ type: 'debugFly', on: true });
    sink.push({ type: 'move', forward: 1, right: 0, sprint: false, yaw: 0, pitch: 0, up: 0 });
    for (let i = 0; i < 26; i++) sim.tick(1 / 30);
    sink.push({ type: 'move', forward: 0, right: 0, sprint: false, yaw: 0, pitch: 0, up: 0 });
    sink.push({ type: 'debugFly', on: false });
    sim.tick(1 / 30);
    const z = sim.current.player.pos.z;
    expect(z > -4.5 + 0.29 || z < -5.5 - 0.29).toBe(true);
  });
});
