import type { Vec3 } from '../../core/math.ts';
import type { MoveIntent } from '../world.ts';

export interface MovementParams {
  walkSpeed: number;
  sprintSpeed: number;
}

/**
 * Horizontal displacement for one tick (plan §0.11: speed is horizontal, slopes don't
 * change it). yaw 0 looks along -Z; positive yaw turns left. Diagonals are normalised.
 */
export function stepMovement(pos: Vec3, intent: MoveIntent, yaw: number, dt: number, p: MovementParams): void {
  let f = intent.forward;
  let s = intent.right;
  const len = Math.hypot(f, s);
  if (len < 1e-6) return;
  if (len > 1) {
    f /= len;
    s /= len;
  }
  const speed = intent.sprint ? p.sprintSpeed : p.walkSpeed;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  pos.x += (-sin * f + cos * s) * speed * dt;
  pos.z += (-cos * f - sin * s) * speed * dt;
}
