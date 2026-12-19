import * as THREE from 'three';
import type { Region } from '../content/schemas/map.ts';
import type { Terrain } from '../sim/terrain.ts';
import { makeValueNoise2D } from '../core/noise.ts';

const GRASS_A = new THREE.Color('#556b2f');
const GRASS_B = new THREE.Color('#6b7a3a');
const DRY = new THREE.Color('#8a8248');
const MUD = new THREE.Color('#3d2f22');

/** Terrain mesh from the same height function the sim uses. Vertex colours: grass, dry grass, mud. */
export function createTerrainMesh(region: Region, terrain: Terrain): THREE.Mesh {
  const b = region.bounds;
  const cell = region.terrain.cell;
  const w = b.max_x - b.min_x;
  const d = b.max_z - b.min_z;
  // A margin beyond the walkable bounds so the edge isn't visible.
  const margin = 80;
  const segX = Math.ceil((w + margin * 2) / cell);
  const segZ = Math.ceil((d + margin * 2) / cell);
  const geo = new THREE.PlaneGeometry(w + margin * 2, d + margin * 2, segX, segZ).rotateX(-Math.PI / 2);
  const cx = region.origin.x + (b.min_x + b.max_x) / 2;
  const cz = region.origin.z + (b.min_z + b.max_z) / 2;
  geo.translate(cx, 0, cz);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const tint = makeValueNoise2D('grass-tint');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, terrain.heightAt(x, z));
    const n = tint(x / 14, z / 14) * 0.5 + 0.5;
    c.copy(GRASS_A).lerp(GRASS_B, n);
    c.lerp(DRY, Math.max(0, tint(x / 40 + 9, z / 40) * 0.6));
    c.lerp(MUD, terrain.mudAt(x, z) * 0.9);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}
