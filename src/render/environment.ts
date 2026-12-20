import * as THREE from 'three';
import type { Config } from '../content/schemas/config.ts';
import { moonIllumination, moonPhase, moonPosition, sunPosition } from '../sim/sun.ts';
import { Lighting } from './lighting.ts';
import { hexToRgb, samplePalette, type PaletteSample } from './palette.ts';
import { Sky, skyDirection } from './sky.ts';
import { FOG_UNIFORMS } from './fog.ts';

/** Sky, light, fog and exposure, all driven by festival time through the palette table. */
export class Environment {
  readonly sky: Sky;
  readonly lighting: Lighting;
  readonly fog = new THREE.FogExp2('#000000', 0.002);
  private readonly sunDir = new THREE.Vector3();
  private readonly moonDir = new THREE.Vector3();
  private readonly config: Config;
  /** Last values, for the debug HUD and the post pass. */
  sunElevation = 0;
  palette: PaletteSample | null = null;

  constructor(scene: THREE.Scene, config: Config) {
    this.config = config;
    this.lighting = new Lighting(config.atmosphere.shadows);
    this.sky = new Sky(config.atmosphere.stars);
    scene.add(this.sky.mesh, this.sky.stars, this.lighting.group);
    scene.fog = this.fog;
    scene.background = null;
  }

  update(festivalTime: number, renderer: THREE.WebGLRenderer, camera: THREE.Camera, focus: THREE.Vector3): void {
    const sun = sunPosition(festivalTime);
    const moon = moonPosition(festivalTime);
    const phase = moonPhase(festivalTime);
    this.sunElevation = sun.elevation;
    skyDirection(sun.azimuth, sun.elevation, this.sunDir);
    skyDirection(moon.azimuth, moon.elevation, this.moonDir);
    const p = samplePalette(this.config.palette, sun.elevation);
    this.palette = p;
    this.sky.update(p, this.sunDir, sun.elevation, this.moonDir, phase, moon.elevation, camera.position);
    const ml = this.config.moonlight;
    this.lighting.update(p, this.sunDir, sun.elevation, this.moonDir, moon.elevation, moonIllumination(phase), { color: hexToRgb(ml.color), intensity: ml.intensity }, focus);
    this.fog.color.setRGB(...p.fogColor, THREE.SRGBColorSpace);
    this.fog.density = p.fogDensity;
    const af = this.config.atmosphere.fog;
    FOG_UNIFORMS.fogSunDir.value.copy(this.sunDir);
    FOG_UNIFORMS.fogSunColor.value.setRGB(...p.sunColor, THREE.SRGBColorSpace);
    FOG_UNIFORMS.fogSunAmount.value = af.sun_tint * THREE.MathUtils.smoothstep(sun.elevation, -4, 2);
    FOG_UNIFORMS.fogBaseHeight.value = af.base_height;
    FOG_UNIFORMS.fogHeightFalloff.value = af.height_falloff;
    renderer.toneMappingExposure = p.exposure; // used only without the post pass
  }
}
