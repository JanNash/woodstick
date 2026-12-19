import { describe, expect, it } from 'vitest';
import { createNpcStates, SEAT_GAP, stepNpcs, type NpcDef, type PlaceDef } from '../../src/sim/systems/npcs.ts';
import { LocalSink, createSimFromContent } from '../../src/sim/index.ts';
import { parseFestivalTime } from '../../src/content/time.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

const flat = { heightAt: () => 1.5, mudAt: () => 0 };
const fire: PlaceDef = { id: 'fire', x: 10, z: 20, radius: 0.9 };
const places = new Map([[fire.id, fire]]);
const T = parseFestivalTime;
const talker = (id: string, from = 'Sat 18:00', to = 'Sun 01:00'): NpcDef => ({ id, schedule: [{ from: T(from), to: T(to), activity: 'talk', place: 'fire' }] });

describe('NPC seats (plan M5)', () => {
  it('seats a group evenly around the place, facing the centre, on the ground', () => {
    const defs = [talker('c'), talker('a'), talker('b')];
    const states = createNpcStates(defs);
    stepNpcs(states, defs, places, flat, T('Sat 19:00'));
    for (const s of states) {
      expect(s.present).toBe(true);
      expect(Math.hypot(s.pos.x - fire.x, s.pos.z - fire.z)).toBeCloseTo(fire.radius + SEAT_GAP);
      expect(s.pos.y).toBe(1.5);
      // forward = (−sin yaw, −cos yaw) points at the fire
      const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
      const dx = fire.x - s.pos.x, dz = fire.z - s.pos.z;
      expect((fx * dx + fz * dz) / Math.hypot(dx, dz)).toBeCloseTo(1);
    }
    const angles = states.map((s) => Math.atan2(s.pos.x - fire.x, s.pos.z - fire.z)).sort((x, y) => x - y);
    const gaps = angles.map((a, i) => ((angles[(i + 1) % 3]! - a + 2 * Math.PI) % (2 * Math.PI)));
    for (const g of gaps) expect(g).toBeCloseTo((2 * Math.PI) / 3);
  });

  it('is deterministic and independent of definition order', () => {
    const a = [talker('a'), talker('b')];
    const b = [talker('b'), talker('a')];
    const sa = createNpcStates(a), sb = createNpcStates(b);
    stepNpcs(sa, a, places, flat, T('Sat 19:00'));
    stepNpcs(sb, b, places, flat, T('Sat 19:00'));
    expect(sa.find((s) => s.id === 'a')!.pos).toEqual(sb.find((s) => s.id === 'a')!.pos);
  });

  it('is absent outside seated entries (walking arrives in M6)', () => {
    const defs: NpcDef[] = [{ id: 'w', schedule: [{ from: T('Sat 10:00'), to: T('Sat 18:00'), activity: 'wander' }] }, talker('t')];
    const states = createNpcStates(defs);
    stepNpcs(states, defs, places, flat, T('Sat 12:00'));
    expect(states.map((s) => s.present)).toEqual([false, false]);
    stepNpcs(states, defs, places, flat, T('Sat 18:00'));
    expect(states[1]!.present).toBe(true);
    stepNpcs(states, defs, places, flat, T('Sun 01:00'));
    expect(states[1]!.present).toBe(false);
  });

  it('base content at Sat 19:00: the guitarist and three talkers are seated, snapshots are copies', async () => {
    const { registry } = await loadContentFromDisk();
    const sim = createSimFromContent(registry, new LocalSink());
    sim.tick(1 / 30);
    const present = sim.current.npcs.filter((n) => n.present);
    expect(present.map((n) => n.activity).sort()).toEqual(['strum', 'talk', 'talk', 'talk']);
    const snap = sim.current;
    (sim.state.npcs[0]!.pos as { x: number }).x = 999;
    expect(snap.npcs[0]!.pos.x).not.toBe(999);
  });
});
