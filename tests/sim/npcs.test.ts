import { describe, expect, it } from 'vitest';
import { createNpcStates, npcSpeed, SEAT_GAP, stepNpcs, NPC_WALK, type AreaDef, type NpcDef, type NpcState, type NpcWorld, type PlaceDef } from '../../src/sim/systems/npcs.ts';
import { LocalSink, createSimFromContent } from '../../src/sim/index.ts';
import { parseFestivalTime } from '../../src/content/time.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';
import type { Collider } from '../../src/sim/systems/collision.ts';

const flat = { heightAt: () => 1.5, mudAt: () => 0 };
const fire: PlaceDef = { id: 'fire', x: 10, z: 20, radius: 0.9 };
const tent: PlaceDef = { id: 'tent', x: -20, z: 40, radius: 1.3, rot: 0.3, w: 2.2, d: 2.6 };
const camp: AreaDef = { id: 'camp', x: -20, z: 40, radius: 8 };
const front: AreaDef = { id: 'front', x: 0, z: -30, radius: 6 };
const world = (colliders: Collider[] = []): NpcWorld => ({
  places: new Map([[fire.id, fire], [tent.id, tent]]),
  areas: new Map([[camp.id, camp], [front.id, front]]),
  terrain: flat,
  colliders,
  bounds: { minX: -1e4, maxX: 1e4, minZ: -1e4, maxZ: 1e4 },
  stage: { x: 0, z: -45 },
});
const T = parseFestivalTime;
const talker = (id: string, from = 'Sat 18:00', to = 'Sun 01:00'): NpcDef => ({ id, schedule: [{ from: T(from), to: T(to), activity: 'talk', place: 'fire' }] });
const step = (states: NpcState[], defs: NpcDef[], t: number, w = world(), dt = 0, snap = false) => stepNpcs(states, defs, w, t, dt, { snap });
/** Run for `seconds` of sim time at 30 Hz from festival time t (festival time held still). */
const run = (states: NpcState[], defs: NpcDef[], t: number, seconds: number, w = world(), each?: () => void) => {
  for (let i = 0; i < seconds * 30; i++) {
    step(states, defs, t, w, 1 / 30);
    each?.();
  }
};
const faces = (s: NpcState, x: number, z: number) => {
  const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
  const dx = x - s.pos.x, dz = z - s.pos.z;
  return (fx * dx + fz * dz) / Math.hypot(dx, dz);
};

describe('NPC seats (plan M5)', () => {
  it('seats a group evenly around the place, facing the centre, on the ground', () => {
    const defs = [talker('c'), talker('a'), talker('b')];
    const states = createNpcStates(defs);
    step(states, defs, T('Sat 19:00'), world(), 0, true);
    for (const s of states) {
      expect(s.present).toBe(true);
      expect(Math.hypot(s.pos.x - fire.x, s.pos.z - fire.z)).toBeCloseTo(fire.radius + SEAT_GAP);
      expect(s.pos.y).toBe(1.5);
      expect(faces(s, fire.x, fire.z)).toBeCloseTo(1);
    }
    const angles = states.map((s) => Math.atan2(s.pos.x - fire.x, s.pos.z - fire.z)).sort((x, y) => x - y);
    const gaps = angles.map((a, i) => ((angles[(i + 1) % 3]! - a + 2 * Math.PI) % (2 * Math.PI)));
    for (const g of gaps) expect(g).toBeCloseTo((2 * Math.PI) / 3);
  });

  it('is deterministic and independent of definition order', () => {
    const a = [talker('a'), talker('b')];
    const b = [talker('b'), talker('a')];
    const sa = createNpcStates(a), sb = createNpcStates(b);
    step(sa, a, T('Sat 19:00'), world(), 0, true);
    step(sb, b, T('Sat 19:00'), world(), 0, true);
    expect(sa.find((s) => s.id === 'a')!.pos).toEqual(sb.find((s) => s.id === 'a')!.pos);
  });

  it('is absent outside its schedule', () => {
    const defs = [talker('t')];
    const states = createNpcStates(defs);
    step(states, defs, T('Sat 12:00'));
    expect(states[0]!.present).toBe(false);
    step(states, defs, T('Sat 18:00'));
    expect(states[0]!.present).toBe(true);
    step(states, defs, T('Sun 01:00'));
    expect(states[0]!.present).toBe(false);
  });
});

describe('NPC schedules and walking (plan M6)', () => {
  const wanderer: NpcDef = {
    id: 'w',
    schedule: [
      { from: T('Sat 12:00'), to: T('Sat 19:30'), activity: 'wander', area: 'camp' },
      { from: T('Sat 19:30'), to: T('Sun 02:00'), activity: 'watchStage', area: 'front' },
      { from: T('Sun 02:00'), to: T('Sun 10:00'), activity: 'sleep', place: 'tent' },
    ],
  };

  it("walks to the next entry's area at its own pace, then stands facing the stage", () => {
    const states = createNpcStates([wanderer]);
    const s = states[0]!;
    step(states, [wanderer], T('Sat 19:00'), world(), 0, true);
    expect(Math.hypot(s.pos.x - camp.x, s.pos.z - camp.z)).toBeLessThan(camp.radius);
    let prev = { ...s.pos };
    let maxStep = 0;
    run(states, [wanderer], T('Sat 19:30'), 120, world(), () => {
      maxStep = Math.max(maxStep, Math.hypot(s.pos.x - prev.x, s.pos.z - prev.z));
      prev = { ...s.pos };
    });
    expect(maxStep).toBeLessThanOrEqual(npcSpeed('w') / 30 + 1e-9);
    expect(npcSpeed('w')).toBeGreaterThanOrEqual(NPC_WALK[0]);
    expect(s.moving).toBe(false);
    expect(Math.hypot(s.pos.x - front.x, s.pos.z - front.z)).toBeLessThan(front.radius);
    expect(faces(s, 0, -45)).toBeCloseTo(1);
    // It walked the whole way (walk cycle distance).
    expect(s.walked).toBeGreaterThan(Math.hypot(camp.x - front.x, camp.z - front.z) - camp.radius - front.radius);
  });

  it('is marked moving while walking (the renderer shows the walk pose)', () => {
    const states = createNpcStates([wanderer]);
    step(states, [wanderer], T('Sat 19:00'), world(), 0, true);
    run(states, [wanderer], T('Sat 19:30'), 2);
    expect(states[0]!.moving).toBe(true);
  });

  it('gets round an obstacle in the way', () => {
    const states = createNpcStates([wanderer]);
    const s = states[0]!;
    step(states, [wanderer], T('Sat 19:00'), world(), 0, true);
    const start = { ...s.pos };
    // A 6 m wall across the straight line, halfway.
    const mid = { x: (start.x + front.x) / 2, z: (start.z + front.z) / 2 };
    const ang = Math.atan2(front.x - start.x, front.z - start.z);
    const wall: Collider = { kind: 'box', id: 'wall', x: mid.x, z: mid.z, hw: 3, hd: 0.2, cos: Math.cos(ang), sin: Math.sin(ang) };
    run(states, [wanderer], T('Sat 19:30'), 150, world([wall]));
    expect(Math.hypot(s.pos.x - front.x, s.pos.z - front.z)).toBeLessThan(front.radius);
  });

  it('walks round a deep block like the mix platform without the stuck fallback (S4)', () => {
    const states = createNpcStates([wanderer]);
    const s = states[0]!;
    step(states, [wanderer], T('Sat 19:00'), world(), 0, true);
    const start = { ...s.pos };
    const mid = { x: (start.x + front.x) / 2, z: (start.z + front.z) / 2 };
    const ang = Math.atan2(front.x - start.x, front.z - start.z);
    // 6 m × 4 m, square across the path (the mix platform's footprint).
    const block: Collider = { kind: 'box', id: 'mix', x: mid.x, z: mid.z, hw: 3, hd: 2, cos: Math.cos(ang), sin: Math.sin(ang) };
    let maxJump = 0;
    let prev = { ...s.pos };
    run(states, [wanderer], T('Sat 19:30'), 150, world([block]), () => {
      maxJump = Math.max(maxJump, Math.hypot(s.pos.x - prev.x, s.pos.z - prev.z));
      prev = { ...s.pos };
    });
    expect(Math.hypot(s.pos.x - front.x, s.pos.z - front.z)).toBeLessThan(front.radius);
    // Walked all the way: never teleported by the stuck fallback.
    expect(maxJump).toBeLessThan(0.1);
  });

  it("sleeps lying beside its tent, along the tent axis; tent mates don't overlap", () => {
    const defs: NpcDef[] = [wanderer, { ...wanderer, id: 'w2' }];
    const states = createNpcStates(defs);
    step(states, defs, T('Sun 03:00'), world(), 0, true);
    for (const s of states) {
      expect(s.activity).toBe('sleep');
      expect(s.yaw).toBeCloseTo(tent.rot!);
      const d = Math.hypot(s.pos.x - tent.x, s.pos.z - tent.z);
      expect(d).toBeGreaterThan(tent.w! / 2);
      expect(d).toBeLessThan(tent.w! / 2 + 2);
    }
    expect(Math.hypot(states[0]!.pos.x - states[1]!.pos.x, states[0]!.pos.z - states[1]!.pos.z)).toBeGreaterThan(1);
  });

  it('a wanderer lingers, then strolls to another point in its area', () => {
    const states = createNpcStates([wanderer]);
    const s = states[0]!;
    step(states, [wanderer], T('Sat 15:00'), world(), 0, true);
    const first = { ...s.goal! };
    const seen = new Set<string>();
    run(states, [wanderer], T('Sat 15:00'), 90, world(), () => seen.add(`${s.goal!.x.toFixed(2)},${s.goal!.z.toFixed(2)}`));
    expect(seen.size).toBeGreaterThan(2);
    expect(s.goal).not.toEqual(first);
    for (const g of seen) {
      const [x, z] = g.split(',').map(Number);
      expect(Math.hypot(x! - camp.x, z! - camp.z)).toBeLessThan(camp.radius);
    }
  });

  it('walkers keep apart', () => {
    const defs: NpcDef[] = ['a', 'b', 'c'].map((id) => ({ ...wanderer, id }));
    const states = createNpcStates(defs);
    step(states, defs, T('Sat 19:00'), world(), 0, true);
    let minD = Infinity;
    run(states, defs, T('Sat 19:30'), 60, world(), () => {
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
        if (states[i]!.moving && states[j]!.moving) minD = Math.min(minD, Math.hypot(states[i]!.pos.x - states[j]!.pos.x, states[i]!.pos.z - states[j]!.pos.z));
      }
    });
    expect(minD).toBeGreaterThan(0.4);
  });

  it('is deterministic: same inputs, same positions', () => {
    const a = createNpcStates([wanderer]), b = createNpcStates([wanderer]);
    for (const st of [a, b]) {
      step(st, [wanderer], T('Sat 15:00'), world(), 0, true);
      run(st, [wanderer], T('Sat 15:00'), 30);
    }
    expect(a[0]).toEqual(b[0]);
  });
});

describe('NPCs in the sim with base content', () => {
  it('Sat 19:00: the guitarist and three talkers are seated; snapshots are copies', async () => {
    const { registry } = await loadContentFromDisk();
    const sim = createSimFromContent(registry, new LocalSink());
    sim.tick(1 / 30);
    const seated = sim.current.npcs.filter((n) => n.present && ['strum', 'talk'].includes(n.activity));
    expect(seated.map((n) => n.activity).sort()).toEqual(['strum', 'talk', 'talk', 'talk']);
    const snap = sim.current;
    (sim.state.npcs[0]!.pos as { x: number }).x = 999;
    expect(snap.npcs[0]!.pos.x).not.toBe(999);
  });
});

describe('M6 AC with base content', () => {
  const load = async () => {
    const { registry } = await loadContentFromDisk();
    const sink = new LocalSink();
    return { registry, sink, sim: createSimFromContent(registry, sink, { debug: true }) };
  };
  const area = (registry: Awaited<ReturnType<typeof load>>['registry'], id: string) => {
    const r = registry.regions[0]!;
    const a = r.areas.find((x) => x.id === id)!;
    return { x: r.origin.x + a.center.x, z: r.origin.z + a.center.z, radius: a.radius };
  };

  it('wanderers walk towards the stage area in the evening', async () => {
    const { registry, sim, sink } = await load();
    const front = area(registry, 'stage_front');
    const dist = () => {
      const d = sim.current.npcs.find((n) => n.id === 'dale')!;
      return Math.hypot(d.pos.x - front.x, d.pos.z - front.z);
    };
    const start = dist();
    // Clock scale 24 from Sat 19:00: Dale leaves at 19:15; run ~70 s of sim time.
    sink.push({ type: 'setTimeScale', scale: 24, rampSeconds: 0 });
    for (let i = 0; i < 30 * 70; i++) sim.tick(1 / 30);
    const dale = sim.current.npcs.find((n) => n.id === 'dale')!;
    expect(dale.activity).toBe('watchStage');
    expect(dale.moving).toBe(true);
    expect(dist()).toBeLessThan(start - 20);
  });

  it('after a jump to the evening, dancers and watchers are at the stage; after 02:30 everyone sleeps at a tent', async () => {
    const { registry, sim, sink } = await load();
    const front = area(registry, 'stage_front');
    sink.push({ type: 'jumpTime', seconds: parseFestivalTime('Sat 23:30') - sim.festivalTime });
    sim.tick(1 / 30);
    for (const id of ['dale', 'rosie', 'moonbeam', 'gus', 'leon']) {
      const n = sim.current.npcs.find((x) => x.id === id)!;
      expect(Math.hypot(n.pos.x - front.x, n.pos.z - front.z), id).toBeLessThan(front.radius);
      expect(n.moving).toBe(false);
    }
    sink.push({ type: 'jumpTime', seconds: parseFestivalTime('Sun 02:40') - sim.festivalTime });
    sim.tick(1 / 30);
    const r = registry.regions[0]!;
    for (const npc of registry.npcs) {
      const n = sim.current.npcs.find((x) => x.id === npc.id)!;
      expect(n.activity, npc.id).toBe('sleep');
      const tent = r.props.find((p) => p.id === npc.home)!;
      expect(Math.hypot(n.pos.x - (r.origin.x + tent.at.x), n.pos.z - (r.origin.z + tent.at.z)), npc.id).toBeLessThan(3);
    }
  });
});

describe('M6 review fixes', () => {
  const load = async () => {
    const { registry } = await loadContentFromDisk();
    const sink = new LocalSink();
    return { registry, sink, sim: createSimFromContent(registry, sink, { debug: true }) };
  };

  it('at 600x from Sat 19:00 everyone is asleep at their tent by Sun 02:40 without jumps (S1)', async () => {
    const { registry, sim, sink } = await load();
    sink.push({ type: 'setTimeScale', scale: 600, rampSeconds: 0 });
    const end = parseFestivalTime('Sun 02:40');
    for (let i = 0; i < 30 * 60 && sim.festivalTime < end; i++) sim.tick(1 / 30);
    expect(sim.festivalTime).toBeGreaterThanOrEqual(end);
    const r = registry.regions[0]!;
    for (const npc of registry.npcs) {
      const n = sim.current.npcs.find((x) => x.id === npc.id)!;
      expect(n.activity, npc.id).toBe('sleep');
      expect(n.moving, npc.id).toBe(false);
      const tent = r.props.find((p) => p.id === npc.home)!;
      expect(Math.hypot(n.pos.x - (r.origin.x + tent.at.x), n.pos.z - (r.origin.z + tent.at.z)), npc.id).toBeLessThan(3);
    }
  });

  it('every seat and sleeping spot in base content is clear of obstacles and reached by walking (S4)', async () => {
    const { registry, sim, sink } = await load();
    sink.push({ type: 'setTimeScale', scale: 24, rampSeconds: 0 });
    // Scale 24 from 19:00; run to 04:00 festival time (~22 min sim) with no jumps.
    const seen = new Map<string, boolean>();
    const end = parseFestivalTime('Sun 04:00');
    let maxJump = 0;
    const prev = new Map(sim.current.npcs.map((n) => [n.id, { ...n.pos }]));
    while (sim.festivalTime < end) {
      sim.tick(1 / 30);
      for (const n of sim.current.npcs) {
        const p = prev.get(n.id)!;
        maxJump = Math.max(maxJump, Math.hypot(n.pos.x - p.x, n.pos.z - p.z));
        prev.set(n.id, { ...n.pos });
        if (n.activity === 'sleep' || n.activity === 'strum' || n.activity === 'talk') {
          const key = `${n.id}:${n.activity}`;
          if (!n.moving) seen.set(key, true);
          else if (!seen.has(key)) seen.set(key, false);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(10);
    // Everyone walked: no teleports (stuck fallback or fast-forward snap) at scale 24.
    expect(maxJump).toBeLessThan(0.1);
    for (const [k, reached] of seen) expect(reached, k).toBe(true);
    void registry;
  });
});
