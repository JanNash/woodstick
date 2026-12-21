/**
 * Look-at targeting (plan M8): a ray from the camera centre against upright capsules
 * around NPCs (and later interactables). Pure maths; the app feeds it figures.
 */

export interface V3 {
  x: number;
  y: number;
  z: number;
}

export interface TargetCapsule {
  id: string;
  /** Feet position. */
  base: V3;
  /** Capsule height (top of the head) and radius, metres. */
  height: number;
  radius: number;
}

/**
 * Distance along the ray (dir must be unit length) to where it passes within `radius` of
 * the upright segment from base + radius to base + height − radius, or null if it misses.
 * Uses the closest approach of the ray to the segment: lenient, fine for a prompt.
 */
export function rayCapsule(origin: V3, dir: V3, c: TargetCapsule): number | null {
  const r = c.radius;
  const y0 = c.base.y + r;
  const y1 = Math.max(y0, c.base.y + c.height - r);
  // Closest points between the ray o + t·d and the vertical segment (x, y, z), y ∈ [y0, y1].
  const wx = origin.x - c.base.x, wz = origin.z - c.base.z;
  const dh = dir.x * dir.x + dir.z * dir.z;
  // Horizontal closest approach (the segment is vertical, so only xz matters for t).
  let t = dh > 1e-9 ? -(wx * dir.x + wz * dir.z) / dh : 0;
  if (t < 0) t = 0;
  const py = origin.y + dir.y * t;
  const sy = Math.min(y1, Math.max(y0, py));
  const px = origin.x + dir.x * t - c.base.x, pz = origin.z + dir.z * t - c.base.z;
  const d = Math.hypot(px, py - sy, pz);
  return d <= r ? t : null;
}

/** The nearest capsule the ray hits within maxDistance (along the ray), or null. */
export function pickTarget(origin: V3, dir: V3, capsules: readonly TargetCapsule[], maxDistance: number): { id: string; distance: number } | null {
  let best: { id: string; distance: number } | null = null;
  for (const c of capsules) {
    const t = rayCapsule(origin, dir, c);
    if (t !== null && t <= maxDistance && (!best || t < best.distance)) best = { id: c.id, distance: t };
  }
  return best;
}
