import * as THREE from 'three';
import type { PaletteSample, Rgb } from './palette.ts';

/**
 * Fixed light pool (plan §4.2 item 6, CLAUDE.md): created once, never added or removed,
 * so three.js never recompiles shaders. Only intensities, colours and positions change.
 *  - 1 directional light shared by sun and moon
 *  - 1 hemisphere light (ambient sky/ground)
 *  - 2 point lights for campfires (driven in M7)
 *  - 3 spot lights for the stage (driven in M7)
 */
export const LIGHT_POOL = { directional: 1, hemisphere: 1, point: 2, spot: 3 } as const;

export class Lighting {
  readonly directional = new THREE.DirectionalLight();
  readonly hemisphere = new THREE.HemisphereLight();
  readonly points: THREE.PointLight[] = [];
  readonly spots: THREE.SpotLight[] = [];
  readonly group = new THREE.Group();

  constructor() {
    this.group.name = 'lighting';
    this.group.add(this.directional, this.directional.target, this.hemisphere);
    for (let i = 0; i < LIGHT_POOL.point; i++) {
      const l = new THREE.PointLight('#ff9a4a', 0, 18, 2);
      l.name = `fire_light_${i}`;
      this.points.push(l);
      this.group.add(l);
    }
    for (let i = 0; i < LIGHT_POOL.spot; i++) {
      const l = new THREE.SpotLight('#ffd9a0', 0, 60, Math.PI / 7, 0.5, 1.5);
      l.name = `stage_spot_${i}`;
      this.spots.push(l);
      this.group.add(l, l.target);
    }
  }

  /**
   * Stopgap until M7 (owner request): the three stage spots hang in front of the deck and
   * light the band, always on (owner request). M7 replaces this with the real stage lighting.
   */
  aimAtStage(x: number, z: number, deckY: number, facing: number): void {
    // facing: yaw of the audience direction (the stage faces +Z at 0 rotation).
    const fx = Math.sin(facing), fz = Math.cos(facing);
    const rx = Math.cos(facing), rz = -Math.sin(facing);
    this.spots.forEach((l, i) => {
      const side = i - 1;
      l.position.set(x + fx * 12 + rx * side * 7, deckY + 10, z + fz * 12 + rz * side * 7);
      l.target.position.set(x + rx * side * 3, deckY + 1, z + fz * 1);
      l.angle = Math.PI / 6;
      l.distance = 0;
      l.decay = 1.2;
    });
    this.stageAimed = true;
  }
  private stageAimed = false;

  get count(): number {
    return this.group.children.filter((o) => (o as THREE.Light).isLight).length;
  }

  /**
   * The directional light blends from sun to moon as the sun sets (weights by elevation),
   * so intensity, colour and direction change continuously: no pops.
   */
  update(p: PaletteSample, sunDir: THREE.Vector3, sunElevation: number, moonDir: THREE.Vector3, moonElevation: number, moonIllum: number, moonlight: { color: Rgb; intensity: number }, focus: THREE.Vector3): void {
    const sunW = THREE.MathUtils.smoothstep(sunElevation, -3, 3);
    const moonW = (1 - sunW) * THREE.MathUtils.smoothstep(moonElevation, -1, 6) * moonIllum;
    const sunI = p.sunIntensity * sunW;
    const moonI = moonlight.intensity * moonW;
    const total = sunI + moonI;
    const k = total > 1e-6 ? moonI / total : 1 - sunW;
    slerpDirection(sunDir, moonDir, k, this.tmpDir);
    this.tmpSun.setRGB(...p.sunColor, THREE.SRGBColorSpace);
    this.tmpMoon.setRGB(...moonlight.color, THREE.SRGBColorSpace);
    this.directional.color.copy(this.tmpSun).lerp(this.tmpMoon, k);
    this.directional.intensity = total;
    this.directional.position.copy(focus).addScaledVector(this.tmpDir, 120);
    this.directional.target.position.copy(focus);
    this.hemisphere.color.setRGB(...p.ambientSky, THREE.SRGBColorSpace);
    this.hemisphere.groundColor.setRGB(...p.ambientGround, THREE.SRGBColorSpace);
    this.hemisphere.intensity = p.ambientIntensity;
    if (this.stageAimed) {
      // Always on (owner request); M7 replaces this stopgap.
      for (const l of this.spots) l.intensity = 600;
    }
  }

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpSun = new THREE.Color();
  private readonly tmpMoon = new THREE.Color();
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpAxis = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();

/**
 * Great-circle interpolation between unit directions. Unlike lerp + normalize it stays
 * finite and continuous when a and b are (nearly) opposite: it then turns about an axis
 * perpendicular to a, through the zenith.
 */
export function slerpDirection(a: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const dot = THREE.MathUtils.clamp(a.dot(b), -1, 1);
  const angle = Math.acos(dot);
  if (angle < 1e-6) return out.copy(a);
  tmpAxis.crossVectors(a, b);
  if (tmpAxis.lengthSq() < 1e-10) {
    tmpAxis.crossVectors(a, UP);
    if (tmpAxis.lengthSq() < 1e-10) tmpAxis.set(1, 0, 0);
  }
  tmpAxis.normalize();
  tmpQuat.setFromAxisAngle(tmpAxis, angle * t);
  return out.copy(a).applyQuaternion(tmpQuat).normalize();
}
