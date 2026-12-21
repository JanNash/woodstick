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
      if (t < 0.5) continue; // fading in
      for (const p of l.points) {
        expect(p.intensity).toBeGreaterThan(FIRE_INTENSITY * 0.5);
        expect(p.intensity).toBeLessThan(FIRE_INTENSITY * 1.1);
      }
      expect(Math.hypot(l.points[0]!.position.x - c.x, l.points[0]!.position.z - c.z)).toBeLessThan(0.2);
    }
  });
});

describe('campfire light hand-over (review 8)', () => {
  it('walking past three fires, a light never jumps: it fades out, moves, fades in, and two lights never share a fire', () => {
    const region = { id: 'r', origin: { x: 0, z: 0 }, props: [0, 10, 20].map((x, i) => ({ id: `f${i}`, kind: 'campfire', at: { x, z: 0 } })) };
    const fires = new Fires([region] as never, () => ({ heightAt: () => 0, mudAt: () => 0 }) as never);
    const l = new Lighting();
    const dt = 1 / 60;
    let moves = 0;
    let prev = l.points.map(() => 0);
    let prevPos = l.points.map((p) => p.position.clone());
    for (let t = 0, x = -5; x <= 25; t += dt, x += 1.4 * dt) {
      fires.update(t, new THREE.Vector3(x, 1.6, 3), l.points, 1);
      l.points.forEach((p, j) => {
        const moved = p.position.distanceTo(prevPos[j]!) > 1;
        if (moved && t > 1) moves++;
        // A light only moves while (nearly) dark, and its level changes gradually.
        if (moved && t > 1) expect(prev[j]!, `light ${j} moved while lit at x=${x.toFixed(1)}`).toBeLessThan(FIRE_INTENSITY * 0.05);
        expect(Math.abs(p.intensity - prev[j]!)).toBeLessThan(FIRE_INTENSITY * 0.2);
      });
      const a = l.points[0]!.position, b = l.points[1]!.position;
      if (l.points[0]!.intensity > 0 && l.points[1]!.intensity > 0) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(5);
      prev = l.points.map((p) => p.intensity);
      prevPos = l.points.map((p) => p.position.clone());
    }
    expect(moves).toBeGreaterThan(0);
  });
});

describe('stage lights with fewer lamps than the pool (review 7)', () => {
  it('leaves the spots without a lamp dark', () => {
    const l = new Lighting();
    const s = new StageLights(0, 0, -14, 2.6, 24, 14, 0, [-1, 1].map((k) => new THREE.Vector3(k * 15, 15, 10)));
    s.aim(l.spots);
    run(s, 'act', 6, l.spots);
    expect(l.spots.map((x) => x.intensity > 0)).toEqual([true, true, false, false]);
  });
});
