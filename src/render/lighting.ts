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
    this.tmpDir.copy(sunDir).lerp(moonDir, k).normalize();
    this.tmpSun.setRGB(...p.sunColor, THREE.SRGBColorSpace);
    this.tmpMoon.setRGB(...moonlight.color, THREE.SRGBColorSpace);
    this.directional.color.copy(this.tmpSun).lerp(this.tmpMoon, k);
    this.directional.intensity = total;
    this.directional.position.copy(focus).addScaledVector(this.tmpDir, 120);
    this.directional.target.position.copy(focus);
    this.hemisphere.color.setRGB(...p.ambientSky, THREE.SRGBColorSpace);
    this.hemisphere.groundColor.setRGB(...p.ambientGround, THREE.SRGBColorSpace);
    this.hemisphere.intensity = p.ambientIntensity;
  }

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpSun = new THREE.Color();
  private readonly tmpMoon = new THREE.Color();
}
