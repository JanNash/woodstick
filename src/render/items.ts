import * as THREE from 'three';
import type { Item, Quest } from '../content/schemas/quest.ts';
import type { Pickup } from '../sim/world.ts';

/** Seconds between glints, and how far away they can be seen (m). */
const GLINT_PERIOD = 2.6;
const GLINT_RANGE = 28;
/** Glint size per metre of distance, so it looks about the same size near and far (m). */
const GLINT_SCALE = 0.04;
const GLINT_MIN = 0.12;

/** Simple shapes per `model` in items.yaml, a little larger than life so they can be found. */
function geometryFor(model: Item['model']): { geometry: THREE.BufferGeometry; lift: number } {
  switch (model) {
    case 'small_box': return { geometry: new THREE.BoxGeometry(0.17, 0.035, 0.05), lift: 0.02 };
    case 'bottle': return { geometry: new THREE.CylinderGeometry(0.035, 0.045, 0.26, 10), lift: 0.13 };
    case 'flower': return { geometry: new THREE.ConeGeometry(0.07, 0.22, 7).rotateX(Math.PI), lift: 0.11 };
    case 'disc': return { geometry: new THREE.CylinderGeometry(0.15, 0.15, 0.012, 24), lift: 0.01 };
  }
}

/** Brightness 0..1 of the glint at `time`: a short flash, then dark. */
export function glint(time: number, seed: number): number {
  const t = (((time + seed) % GLINT_PERIOD) + GLINT_PERIOD) % GLINT_PERIOD;
  return t < 0.7 ? Math.sin((t / 0.7) * Math.PI) ** 2 : 0;
}

function glintTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const spot = (sx: number, sy: number, r: number) => {
    g.save();
    g.translate(32, 32);
    g.scale(sx, sy);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(-r, -r, 2 * r, 2 * r);
    g.restore();
  };
  spot(1, 0.09, 31);
  spot(0.09, 1, 31);
  spot(1, 1, 9);
  return new THREE.CanvasTexture(c);
}

/**
 * Quest items lying in the world (plan M9). Every spawn's mesh exists from the start and is
 * only shown while the sim lists it, so shaders and the fog patch are ready. A small glint
 * makes them findable at night without adding a light.
 */
export class ItemView {
  readonly group = new THREE.Group();
  private readonly spots = new Map<string, { object: THREE.Group; glint: THREE.Sprite; seed: number }>();

  constructor(quests: readonly Quest[], items: readonly Item[]) {
    this.group.name = 'items';
    const defs = new Map(items.map((i) => [i.id, i]));
    const map = glintTexture();
    let k = 0;
    for (const s of quests.flatMap((q) => q.spawns)) {
      const def = defs.get(s.item);
      if (!def) continue;
      const { geometry, lift } = geometryFor(def.model);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: def.color }));
      mesh.position.y = lift;
      mesh.castShadow = true;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: '#fff0cf', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, opacity: 0 }));
      const object = new THREE.Group();
      object.add(mesh, sprite);
      object.rotation.y = 0.6 + k * 1.9;
      object.visible = false;
      this.group.add(object);
      this.spots.set(s.id, { object, glint: sprite, seed: k * 0.9 });
      k++;
    }
  }

  update(time: number, pickups: readonly Readonly<Pickup>[], camera: THREE.Vector3): void {
    for (const [id, s] of this.spots) {
      const p = pickups.find((x) => x.id === id);
      s.object.visible = p !== undefined;
      if (!p) continue;
      s.object.position.set(p.pos.x, p.pos.y, p.pos.z);
      const d = camera.distanceTo(s.object.position);
      const size = Math.max(GLINT_MIN, Math.min(d, GLINT_RANGE) * GLINT_SCALE);
      s.glint.scale.setScalar(size);
      s.glint.position.y = 0.03 + size / 2; // the whole star above the ground
      const near = 1 - THREE.MathUtils.smoothstep(d, GLINT_RANGE * 0.6, GLINT_RANGE);
      s.glint.material.opacity = 0.8 * near * glint(time, s.seed);
    }
  }
}
