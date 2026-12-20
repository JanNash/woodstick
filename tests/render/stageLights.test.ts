import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHT_POOL, Lighting } from '../../src/render/lighting.ts';
import { STAGE_SPOT_INTENSITY, StageLights } from '../../src/render/stage/lights.ts';
import { FIRE_INTENSITY, Fires } from '../../src/render/fires.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';
import { createTerrain } from '../../src/sim/index.ts';
import type { StageState } from '../../src/sim/systems/lineup.ts';

const run = (s: StageLights, phase: StageState['phase'], seconds: number, spots: THREE.SpotLight[]) => {
  for (let t = 0; t < seconds; t += 1 / 60) s.update(1 / 60, t, { phase } as StageState, 1, spots);
};

describe('stage lights (M7)', () => {
  it('follow the stage: full during an act, dim at changeover, off when closed, without changing the light count', () => {
    const l = new Lighting();
    const count = l.count;
    const s = new StageLights(0, 0, -14, 2.6, 24, 14, 0, [-1, 1, -2, 2].map((k) => new THREE.Vector3(k * 15, 15, 10)));
    s.aim(l.spots);
    run(s, 'act', 6, l.spots);
    expect(l.spots[0]!.intensity).toBeCloseTo(STAGE_SPOT_INTENSITY, 0);
    run(s, 'changeover', 6, l.spots);
    expect(l.spots[0]!.intensity).toBeLessThan(STAGE_SPOT_INTENSITY * 0.5);
    expect(l.spots[0]!.intensity).toBeGreaterThan(0);
    run(s, 'closed', 8, l.spots);
    expect(l.spots[0]!.intensity).toBeLessThan(1);
    expect(l.count).toBe(count);
  });

  it('shine from the base map towers onto the deck', async () => {
    const { registry } = await loadContentFromDisk();
    const r = registry.regions.find((x) => x.stage_lights.length > 0)!;
    expect(r.stage_lights).toHaveLength(LIGHT_POOL.spot);
    const lamps = r.stage_lights.map((sl) => {
      const p = r.props.find((q) => q.id === sl.prop)!;
      return new THREE.Vector3(r.origin.x + p.at.x, sl.height, r.origin.z + p.at.z);
    });
    const l = new Lighting();
    const s = new StageLights(0, 0, -14, 2.6, 24, 14, 0, lamps);
    s.aim(l.spots);
    for (const sp of l.spots) {
      expect(sp.position.z).toBeGreaterThan(-14 + 7); // in front of the deck (+Z)
      expect(sp.target.position.y).toBeCloseTo(2.8, 1); // at the band
      expect(Math.abs(sp.target.position.z + 14)).toBeLessThan(7); // on the deck
    }
  });
});

describe('campfire lights (M7)', () => {
  it('go to the nearest fires with flicker that stays positive and bounded', async () => {
    const { registry } = await loadContentFromDisk();
    const fires = new Fires(registry.regions, (id) => createTerrain(registry.regions.find((r) => r.id === id)!));
    const l = new Lighting();
    const campfires = registry.regions.flatMap((r) => r.props.filter((p) => p.kind === 'campfire').map((p) => ({ x: r.origin.x + p.at.x, z: r.origin.z + p.at.z })));
    const c = campfires[0]!;
    for (let t = 0; t < 10; t += 0.05) {
      fires.update(t, new THREE.Vector3(c.x, 1.6, c.z + 2), l.points, 1);
      for (const p of l.points) {
        expect(p.intensity).toBeGreaterThan(FIRE_INTENSITY * 0.5);
        expect(p.intensity).toBeLessThan(FIRE_INTENSITY * 1.1);
      }
      expect(Math.hypot(l.points[0]!.position.x - c.x, l.points[0]!.position.z - c.z)).toBeLessThan(0.2);
    }
  });
});
