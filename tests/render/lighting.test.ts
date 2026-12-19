import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHT_POOL, Lighting, slerpDirection } from '../../src/render/lighting.ts';
import { samplePalette } from '../../src/render/palette.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

describe('fixed light pool', () => {
  it('creates a constant set of lights that updates never change', async () => {
    const { registry } = await loadContentFromDisk();
    const keys = registry.config!.palette;
    const l = new Lighting();
    const expected = LIGHT_POOL.directional + LIGHT_POOL.hemisphere + LIGHT_POOL.point + LIGHT_POOL.spot;
    expect(l.count).toBe(expected);
    const dir = new THREE.Vector3(0, 1, 0);
    for (let e = -30; e <= 60; e += 5) {
      l.update(samplePalette(keys, e), dir, e, dir, 10, 0.2, { color: [0.5, 0.6, 0.8], intensity: 0.5 }, new THREE.Vector3());
      expect(l.count).toBe(expected);
    }
    // Non-directional real-time lights within the §7 budget (≤ 6).
    expect(LIGHT_POOL.point + LIGHT_POOL.spot).toBeLessThanOrEqual(6);
  });

  it('directional intensity changes continuously through sunset', async () => {
    const { registry } = await loadContentFromDisk();
    const keys = registry.config!.palette;
    const l = new Lighting();
    const sun = new THREE.Vector3(0, 0.1, -1).normalize();
    const moon = new THREE.Vector3(0.5, 0.5, 0).normalize();
    let prev: number | null = null;
    for (let e = 8; e >= -8; e -= 0.05) {
      l.update(samplePalette(keys, e), sun, e, moon, 20, 0.15, { color: [0.5, 0.6, 0.8], intensity: 0.5 }, new THREE.Vector3());
      if (prev !== null) expect(Math.abs(l.directional.intensity - prev)).toBeLessThan(0.05);
      prev = l.directional.intensity;
    }
  });
});

describe('sun → moon direction blend', () => {
  it.each([
    ['opposite (full moon)', new THREE.Vector3(0, 0.05, -1).normalize(), new THREE.Vector3(0, -0.05, 1).normalize()],
    ['exactly opposite, horizontal', new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0)],
    ['40° apart', new THREE.Vector3(0, 0.1, -1).normalize(), new THREE.Vector3(0.64, 0.3, -0.7).normalize()],
  ])('%s: stays finite and turns in small steps', (_name, a, b) => {
    const out = new THREE.Vector3();
    let prev = a.clone();
    const total = a.angleTo(b);
    for (let k = 0; k <= 1.0001; k += 0.01) {
      slerpDirection(a, b, Math.min(k, 1), out);
      expect(Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z)).toBe(true);
      expect(out.length()).toBeCloseTo(1, 6);
      expect(out.angleTo(prev)).toBeLessThanOrEqual(total * 0.01 + 1e-6);
      prev = out.clone();
    }
    expect(out.angleTo(b)).toBeLessThan(1e-5);
  });
});
