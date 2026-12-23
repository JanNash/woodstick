import { describe, expect, it } from 'vitest';
import { FixedLoop } from '../../src/core/loop.ts';
import { LocalSink, Sim, resolveCircle, type Collider, type SimWorldDef } from '../../src/sim/index.ts';

const DT = 1 / 30;
const move = (forward: number, right = 0, sprint = false, yaw = 0) => ({ type: 'move' as const, forward, right, sprint, yaw, pitch: 0 });

function simWith(world?: Partial<SimWorldDef>, spawn = { x: 0, y: 0, z: 0 }) {
  const sink = new LocalSink();
  const base: SimWorldDef = {
    terrain: { heightAt: () => 0, mudAt: () => 0 },
    colliders: [],
    bounds: { minX: -1000, maxX: 1000, minZ: -1000, maxZ: 1000 },
    movement: { walkSpeed: 1.4, sprintSpeed: 3.5 },
    playerRadius: 0.3,
    npcs: [],
    places: new Map(),
  };
  const sim = new Sim({ seed: 1, spawn, world: { ...base, ...world } }, sink);
  return { sim, sink };
}

describe('movement (flat ground)', () => {
  it('M2 AC: 10 s at walking speed covers 14 m ± 0.1', () => {
    const { sim, sink } = simWith();
    sink.push(move(1));
    for (let i = 0; i < 300; i++) sim.tick(DT);
    expect(Math.hypot(sim.state.player.pos.x, sim.state.player.pos.z)).toBeCloseTo(14, 1);
    expect(Math.abs(Math.hypot(sim.state.player.pos.x, sim.state.player.pos.z) - 14)).toBeLessThan(0.1);
  });

  it('sprint is 3.5 m/s; yaw 0 walks towards -Z', () => {
    const { sim, sink } = simWith();
    sink.push(move(1, 0, true));
    for (let i = 0; i < 30; i++) sim.tick(DT);
    expect(sim.state.player.pos.z).toBeCloseTo(-3.5, 6);
    expect(sim.state.player.pos.x).toBeCloseTo(0, 6);
  });

  it('diagonal movement is not faster', () => {
    const { sim, sink } = simWith();
    sink.push(move(1, 1));
    for (let i = 0; i < 30; i++) sim.tick(DT);
    expect(Math.hypot(sim.state.player.pos.x, sim.state.player.pos.z)).toBeCloseTo(1.4, 6);
  });

  it('strafing right with yaw 0 moves towards +X', () => {
    const { sim, sink } = simWith();
    sink.push(move(0, 1));
    sim.tick(DT);
    expect(sim.state.player.pos.x).toBeGreaterThan(0);
  });

  it.each([20, 60, 144])('held W for 1 s of frames at %i fps covers the same distance (input sampled per tick)', (fps) => {
    const { sim, sink } = simWith();
    let held = true;
    // Mirrors app/boot.ts: input is sampled inside onTick, before sim.tick.
    const loop = new FixedLoop({ tickRate: 30, maxTicksPerFrame: 5 }, (dt) => {
      if (held) sink.push(move(1));
      sim.tick(dt);
    });
    for (let i = 0; i < fps; i++) loop.advance(1 / fps);
    held = false;
    const d = -sim.state.player.pos.z;
    expect(Math.abs(d - 1.4)).toBeLessThanOrEqual(1.4 / 30 + 1e-9); // within one tick
  });

  it('does not move while paused', () => {
    const { sim, sink } = simWith();
    sink.push({ type: 'setPaused', paused: true });
    sink.push(move(1));
    for (let i = 0; i < 30; i++) sim.tick(DT);
    expect(sim.state.player.pos.z).toBe(0);
  });

  it('follows the ground height', () => {
    const { sim, sink } = simWith({ terrain: { heightAt: (_x, z) => -z * 0.1, mudAt: () => 0 } });
    sink.push(move(1));
    for (let i = 0; i < 300; i++) sim.tick(DT);
    expect(sim.state.player.pos.y).toBeCloseTo(1.4, 6); // z = -14 → y = 1.4
  });
});

describe('collision', () => {
  const tent: Collider = { kind: 'box', id: 'tent', x: 0, z: -5, hw: 1, hd: 1.5, cos: 1, sin: 0 };
  const fire: Collider = { kind: 'circle', id: 'fire', x: 0, z: -5, r: 0.8 };

  it.each([tent, fire])('cannot walk into a %s', (c) => {
    const { sim, sink } = simWith({ colliders: [c] });
    sink.push(move(1, 0, true));
    for (let i = 0; i < 300; i++) sim.tick(DT);
    const p = sim.state.player.pos;
    const front = c.kind === 'box' ? c.z + c.hd : c.z + c.r;
    expect(p.z).toBeGreaterThanOrEqual(front + 0.3 - 1e-6);
  });

  it('slides along a wall when walking into it at an angle', () => {
    const wall: Collider = { kind: 'box', id: 'wall', x: 0, z: -3, hw: 50, hd: 0.5, cos: 1, sin: 0 };
    const { sim, sink } = simWith({ colliders: [wall] });
    sink.push(move(1, 0, false, Math.PI / 4)); // 45° left of -Z
    for (let i = 0; i < 300; i++) sim.tick(DT);
    const p = sim.state.player.pos;
    expect(p.z).toBeCloseTo(-3 + 0.5 + 0.3, 5);
    expect(p.x).toBeLessThan(-5); // kept moving along the wall
  });

  it('rotated boxes block in their own frame', () => {
    const a = Math.PI / 4;
    const box: Collider = { kind: 'box', id: 'b', x: 0, z: 0, hw: 2, hd: 0.2, cos: Math.cos(a), sin: Math.sin(a) };
    // A point on the rotated box's long axis (u = 1.5, v = 0) in world coordinates.
    const pos = { x: 1.5 * Math.cos(a), z: -1.5 * Math.sin(a) };
    resolveCircle(pos, 0.3, [box], { minX: -10, maxX: 10, minZ: -10, maxZ: 10 });
    const u = pos.x * Math.cos(a) - pos.z * Math.sin(a);
    const v = pos.x * Math.sin(a) + pos.z * Math.cos(a);
    expect(Math.abs(v)).toBeCloseTo(0.5, 6); // pushed out through the near long face
    expect(u).toBeCloseTo(1.5, 6);
  });

  it('stays inside the map bounds', () => {
    const { sim, sink } = simWith({ bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 } });
    sink.push(move(1, 0, true));
    for (let i = 0; i < 300; i++) sim.tick(DT);
    expect(sim.state.player.pos.z).toBeCloseTo(-4.7, 6);
  });
});

describe('debug speed (dev builds and the cheat code)', () => {
  it('is rejected unless the sim allows debug commands', async () => {
    const { Sim, LocalSink } = await import('../../src/sim/index.ts');
    const sink = new LocalSink();
    const sim = new Sim({ seed: 1, spawn: { x: 0, y: 0, z: 0 } }, sink);
    sink.push({ type: 'debugSpeed', factor: 10 });
    sim.tick(1 / 30);
    const ack = sim.events.drain().find((e) => e.type === 'ack');
    expect(ack).toMatchObject({ ack: { status: 'rejected', reason: 'debug commands are disabled' } });
    // The cheat code turns them on while the game runs.
    sim.enableDebug();
    sink.push({ type: 'debugSpeed', factor: 10 });
    sink.push({ type: 'debugFly', on: true });
    sim.tick(1 / 30);
    expect(sim.current.player).toMatchObject({ speedFactor: 10, flying: true });
  });

  it('multiplies walking speed by the factor', async () => {
    const { Sim, LocalSink } = await import('../../src/sim/index.ts');
    const sink = new LocalSink();
    const sim = new Sim({ seed: 1, spawn: { x: 0, y: 0, z: 0 }, debug: true }, sink);
    sink.push({ type: 'debugSpeed', factor: 10 });
    sink.push({ type: 'move', forward: 1, right: 0, sprint: false, yaw: 0, pitch: 0 });
    for (let i = 0; i < 30; i++) sim.tick(1 / 30);
    expect(-sim.current.player.pos.z).toBeCloseTo(14, 1);
    sink.push({ type: 'debugSpeed', factor: 0.5 });
    sim.tick(1 / 30);
    expect(sim.events.drain().filter((e) => e.type === 'ack').at(-1)).toMatchObject({ ack: { status: 'rejected', reason: 'invalid speed factor' } });
  });
});

describe('review M5/M7', () => {
  it('jumpTime is a debug command', async () => {
    const { Sim, LocalSink } = await import('../../src/sim/index.ts');
    for (const debug of [false, true]) {
      const sink = new LocalSink();
      const sim = new Sim({ seed: 1, spawn: { x: 0, y: 0, z: 0 }, debug }, sink);
      sink.push({ type: 'jumpTime', seconds: 3600 });
      sim.tick(1 / 30);
      const ack = sim.events.drain().find((e) => e.type === 'ack');
      expect(ack).toMatchObject({ ack: { status: debug ? 'applied' : 'rejected' } });
      expect(sim.festivalTime > 3000).toBe(debug);
    }
  });

  it('10x sprint does not tunnel through a thin log', async () => {
    const { Sim, LocalSink } = await import('../../src/sim/index.ts');
    const sink = new LocalSink();
    const log = { kind: 'box' as const, id: 'log', x: 0, z: -3, hw: 0.9, hd: 0.175, cos: 1, sin: 0 };
    const sim = new Sim({ seed: 1, spawn: { x: 0, y: 0, z: 0 }, debug: true, world: {
      terrain: { heightAt: () => 0, mudAt: () => 0 }, colliders: [log], bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
      movement: { walkSpeed: 1.4, sprintSpeed: 3.5 }, playerRadius: 0.3, npcs: [], places: new Map(),
    } }, sink);
    sink.push({ type: 'debugSpeed', factor: 10 });
    sink.push({ type: 'move', forward: 1, right: 0, sprint: true, yaw: 0, pitch: 0 });
    for (let i = 0; i < 30; i++) sim.tick(1 / 30);
    expect(sim.current.player.pos.z).toBeGreaterThan(-3 + 0.175);
  });
});
