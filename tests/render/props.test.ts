import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createProps } from '../../src/render/props.ts';
import { createTerrain } from '../../src/sim/terrain.ts';
import type { Region } from '../../src/content/schemas/map.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

const meshes = (g: THREE.Object3D) => {
  let n = 0;
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; });
  return n;
};

describe('static props are merged per material', () => {
  it('base region: at most two meshes per distinct material (casters / non-casters)', async () => {
    const { registry } = await loadContentFromDisk();
    const region = registry.regions[0]!;
    const group = createProps(region, createTerrain(region));
    const materials = new Set<THREE.Material>();
    group.traverse((o) => { if ((o as THREE.Mesh).isMesh) materials.add((o as THREE.Mesh).material as THREE.Material); });
    expect(meshes(group)).toBeLessThanOrEqual(materials.size * 2);
    expect(meshes(group)).toBeLessThan(25);
  });

  it('doubling the tents adds no meshes', async () => {
    const { registry } = await loadContentFromDisk();
    const region = registry.regions[0]!;
    const tents = region.props.filter((p) => p.kind === 'tent');
    const doubled: Region = { ...region, props: [...region.props, ...tents.map((t, i) => ({ ...t, id: `extra_${i}`, at: { x: t.at.x + 5, z: t.at.z } }))] };
    expect(meshes(createProps(doubled, createTerrain(doubled)))).toBe(meshes(createProps(region, createTerrain(region))));
  });
});
