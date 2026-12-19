import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Prop, Region } from '../content/schemas/map.ts';
import type { Terrain } from '../sim/terrain.ts';

const DEFAULT_COLORS: Record<Prop['kind'], string> = {
  tent: '#8a6f3c',
  stage: '#3b2f26',
  speaker_tower: '#2a2520',
  campfire: '#5a5249',
  sign: '#a07a4a',
  log: '#4a3524',
  rock: '#6e6a62',
  tree: '#2f3b22',
  fence: '#7a6346',
  platform: '#5a4632',
};

const materials = new Map<string, THREE.MeshLambertMaterial>();
const mat = (color: string) => {
  let m = materials.get(color);
  if (!m) materials.set(color, (m = new THREE.MeshLambertMaterial({ color })));
  return m;
};

/**
 * Simple primitives for map props, placed from map.yaml (no hard-coded positions). Static
 * geometry is merged per material, so draw calls don't grow with the number of props.
 */
export function createProps(region: Region, terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'props';
  const byMaterial = new Map<THREE.Material, { casters: THREE.BufferGeometry[]; others: THREE.BufferGeometry[] }>();
  for (const p of region.props) {
    const obj = buildProp(p);
    const x = region.origin.x + p.at.x;
    const z = region.origin.z + p.at.z;
    obj.position.set(x, terrain.heightAt(x, z), z);
    obj.rotation.y = (p.rot_deg * Math.PI) / 180;
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const g = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld);
      const flat = g.index ? g.toNonIndexed() : g;
      for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
      const bucket = byMaterial.get(o.material as THREE.Material) ?? { casters: [], others: [] };
      (p.kind === 'campfire' ? bucket.others : bucket.casters).push(flat);
      byMaterial.set(o.material as THREE.Material, bucket);
    });
  }
  for (const [material, { casters, others }] of byMaterial) {
    for (const [list, cast] of [[casters, true], [others, false]] as const) {
      if (list.length === 0) continue;
      const merged = mergeGeometries(list as THREE.BufferGeometry[], false);
      if (!merged) throw new Error(`Couldn't merge prop geometry for a material (mismatched attributes?)`);
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}

function buildProp(p: Prop): THREE.Object3D {
  const color = p.color ?? DEFAULT_COLORS[p.kind];
  const g = new THREE.Group();
  const box = 'box' in p.shape ? p.shape.box : null;
  const circle = 'circle' in p.shape ? p.shape.circle : null;
  switch (p.kind) {
    case 'tent': {
      // A ridge tent: triangular prism.
      const { w, d, h } = box!;
      const shape = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
      g.add(new THREE.Mesh(geo, mat(color)));
      break;
    }
    case 'stage': {
      const { w, d, h } = box!;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), mat(color));
      g.add(deck);
      if (p.id === 'main_stage') {
        // Back wall and roof frame (render only; the collider is the deck footprint).
        const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 9, 0.4).translate(0, h + 4.5, -d / 2 + 0.2), mat('#2b241e'));
        const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 2, 0.5, d + 1).translate(0, h + 9.5, 0), mat('#241e19'));
        g.add(wall, roof);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 9.5, 0.5).translate((sx * w) / 2, h + 4.75, (sz * d) / 2), mat('#2b241e')));
        }
      }
      break;
    }
    case 'speaker_tower': {
      const { w, d, h } = box!;
      const leg = mat('#3a332b');
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, h, 0.2).translate((sx * w) / 2.4, h / 2, (sz * d) / 2.4), leg));
      }
      g.add(new THREE.Mesh(new THREE.BoxGeometry(w * 1.2, 2.4, d * 1.1).translate(0, h - 1.4, 0), mat(color)));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(w * 1.1, 1.8, d).translate(0, h * 0.45, 0), mat(color)));
      break;
    }
    case 'campfire': {
      const r = circle!.r;
      const stone = mat(color);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16 + (i % 3) * 0.03, 0), stone);
        s.position.set(Math.cos(a) * r * 0.85, 0.08, Math.sin(a) * r * 0.85);
        g.add(s);
      }
      const wood = mat('#3b2a1c');
      for (let i = 0; i < 4; i++) {
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, r * 1.3, 5), wood);
        l.rotation.set(Math.PI / 2.6, (i / 4) * Math.PI * 2, 0);
        l.position.y = 0.18;
        g.add(l);
      }
      break;
    }
    case 'sign': {
      // Two posts and a board on top; the painted face is drawn by the stage sign (M6).
      const { w, d, h } = box!;
      const { boardY, boardH } = signBoard(h);
      g.add(new THREE.Mesh(new THREE.BoxGeometry(w, boardH, d).translate(0, boardY, 0), mat(color)));
      for (const sx of [-1, 1]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, h, 0.12).translate(sx * w * 0.42, h / 2, -d), mat('#4a3524')));
      break;
    }
    case 'tree': {
      const h = circle!.h;
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(circle!.r * 0.6, circle!.r, h * 0.45, 6).translate(0, h * 0.225, 0), mat('#3b2c20')));
      g.add(new THREE.Mesh(new THREE.ConeGeometry(h * 0.28, h * 0.75, 7).translate(0, h * 0.62, 0), mat(color)));
      break;
    }
    default: {
      if (box) g.add(new THREE.Mesh(new THREE.BoxGeometry(box.w, box.h, box.d).translate(0, box.h / 2, 0), mat(color)));
      else if (circle) g.add(new THREE.Mesh(new THREE.CylinderGeometry(circle.r, circle.r, circle.h, 10).translate(0, circle.h / 2, 0), mat(color)));
    }
  }
  return g;
}

/** A sign's board: centre height and height for a sign prop of height h. */
export function signBoard(h: number): { boardY: number; boardH: number } {
  const boardH = h * 0.55;
  return { boardY: h - boardH / 2, boardH };
}
