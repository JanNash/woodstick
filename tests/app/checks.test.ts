import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { currentMilestone, milestones, parseChecks, parseGo, resolveGoPlace, type GoWorld } from '../../src/app/checks.ts';
import { parseFestivalTime } from '../../src/content/time.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

const doc = readFileSync('docs/AUDIO-TESTS.md', 'utf8');

describe('checks from AUDIO-TESTS.md', () => {
  it('parses both tables with ids, milestones and Go specs', () => {
    const checks = parseChecks(doc);
    const byId = new Map(checks.map((c) => [c.id, c]));
    expect(byId.get('#8')).toMatchObject({ title: 'Act change', milestone: 'M6', go: { time: 'Sat 20:25', place: { id: 'stage_front' } } });
    expect(byId.get('#10')!.milestone).toBeNull();
    expect(byId.get('V5')).toMatchObject({ milestone: 'M6', go: { time: 'Sun 02:05', place: { id: 'tent_02' } } });
    expect(byId.get('#5')!.go!.place).toEqual({ x: 0, z: 250 });
    expect(milestones(checks)).toEqual(['M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M9b', 'M10', 'M11']);
    expect(milestones(checks)).toContain(currentMilestone(doc));
  });

  it('parses Go forms', () => {
    expect(parseGo('')).toBeNull();
    expect(parseGo('Sun 02:05')).toEqual({ time: 'Sun 02:05', place: null });
    expect(parseGo('@ -3.5, 12')).toEqual({ time: null, place: { x: -3.5, z: 12 } });
    expect(parseGo('Sat 19:13 @ 0,110 > camp_west')).toEqual({ time: 'Sat 19:13', place: { x: 0, z: 110 }, face: { id: 'camp_west' } });
  });

  it('every Go time parses and every Go place exists in base content', async () => {
    const { registry } = await loadContentFromDisk();
    const r = registry.regions[0]!;
    const world: GoWorld = {
      prop: (id) => {
        const p = r.props.find((x) => x.id === id);
        return p && { x: r.origin.x + p.at.x, z: r.origin.z + p.at.z };
      },
      area: (id) => {
        const a = r.areas.find((x) => x.id === id);
        return a && { x: r.origin.x + a.center.x, z: r.origin.z + a.center.z };
      },
      stage: { x: 0, z: -14 },
    };
    for (const c of parseChecks(doc)) {
      if (!c.go) continue;
      if (c.go.time) expect(Number.isFinite(parseFestivalTime(c.go.time)), c.id).toBe(true);
      if (c.go.place) expect(resolveGoPlace(c.go.place, world, c.go.face ?? null), c.id).not.toBeNull();
    }
  });

  it('stands south of a prop facing it, and faces the stage elsewhere', () => {
    const world: GoWorld = { prop: (id) => (id === 'p' ? { x: 5, z: 5 } : undefined), area: () => undefined, stage: { x: 0, z: 0 } };
    expect(resolveGoPlace({ id: 'p' }, world)).toMatchObject({ x: 5, z: 9 });
    expect(resolveGoPlace({ id: 'p' }, world)!.yaw).toBeCloseTo(0);
    const at = resolveGoPlace({ x: 0, z: 10 }, world)!;
    // Facing -Z (north) towards the stage: yaw 0.
    expect(at.yaw).toBeCloseTo(0);
    expect(resolveGoPlace({ id: 'nope' }, world)).toBeNull();
    // Facing south (+Z) towards a point: yaw π.
    expect(Math.abs(resolveGoPlace({ x: 0, z: 0 }, world, { x: 0, z: 10 })!.yaw)).toBeCloseTo(Math.PI);
  });
});
