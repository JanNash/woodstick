import type { Region } from '../../content/schemas/map.ts';

/** 2D colliders on the ground plane, world metres. Boxes are oriented (rotation about Y). */
export type Collider =
  | { kind: 'circle'; id: string; x: number; z: number; r: number }
  | { kind: 'box'; id: string; x: number; z: number; hw: number; hd: number; cos: number; sin: number };

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

export function collidersFromRegion(region: Region): Collider[] {
  const out: Collider[] = [];
  for (const p of region.props) {
    if (!p.solid) continue;
    const x = region.origin.x + p.at.x;
    const z = region.origin.z + p.at.z;
    if ('circle' in p.shape) out.push({ kind: 'circle', id: p.id, x, z, r: p.shape.circle.r });
    else {
      const a = (p.rot_deg * Math.PI) / 180;
      out.push({ kind: 'box', id: p.id, x, z, hw: p.shape.box.w / 2, hd: p.shape.box.d / 2, cos: Math.cos(a), sin: Math.sin(a) });
    }
  }
  return out;
}

export function boundsFromRegion(region: Region): Bounds {
  const b = region.bounds;
  return { minX: region.origin.x + b.min_x, maxX: region.origin.x + b.max_x, minZ: region.origin.z + b.min_z, maxZ: region.origin.z + b.max_z };
}

/**
 * Push a circle (x, z, r) out of every collider and keep it inside the bounds. Resolving
 * penetration along the contact normal makes movement slide along walls.
 */
export function resolveCircle(pos: { x: number; z: number }, r: number, colliders: readonly Collider[], bounds: Bounds, iterations = 3): void {
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (const c of colliders) {
      if (c.kind === 'circle') {
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const min = c.r + r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2);
        const nx = d > 1e-9 ? dx / d : 1;
        const nz = d > 1e-9 ? dz / d : 0;
        pos.x = c.x + nx * min;
        pos.z = c.z + nz * min;
        moved = true;
      } else {
        // Into the box's local frame (rotate by -angle). Local axes: u (width), v (depth).
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const u = dx * c.cos - dz * c.sin;
        const v = dx * c.sin + dz * c.cos;
        const cu = Math.max(-c.hw, Math.min(c.hw, u));
        const cv = Math.max(-c.hd, Math.min(c.hd, v));
        const pu = u - cu;
        const pv = v - cv;
        const d2 = pu * pu + pv * pv;
        let nu: number;
        let nv: number;
        if (d2 > 1e-12) {
          if (d2 >= r * r) continue;
          const d = Math.sqrt(d2);
          nu = cu + (pu / d) * r;
          nv = cv + (pv / d) * r;
        } else {
          // Centre inside the box: exit through the nearest face.
          const exits = [c.hw - u, u + c.hw, c.hd - v, v + c.hd];
          const i = exits.indexOf(Math.min(...exits));
          nu = i === 0 ? c.hw + r : i === 1 ? -c.hw - r : u;
          nv = i === 2 ? c.hd + r : i === 3 ? -c.hd - r : v;
        }
        // Back to world (inverse rotation; matches three.js rotation.y = angle).
        pos.x = c.x + nu * c.cos + nv * c.sin;
        pos.z = c.z - nu * c.sin + nv * c.cos;
        moved = true;
      }
    }
    pos.x = Math.max(bounds.minX + r, Math.min(bounds.maxX - r, pos.x));
    pos.z = Math.max(bounds.minZ + r, Math.min(bounds.maxZ - r, pos.z));
    if (!moved) break;
  }
}
