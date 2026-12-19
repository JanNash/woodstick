import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHT_POOL, Lighting } from '../../src/render/lighting.ts';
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
