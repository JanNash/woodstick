import * as THREE from 'three';
import { BloomEffect, Effect, EffectComposer, EffectPass, NoiseEffect, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect, BlendFunction } from 'postprocessing';
import type { Atmosphere } from '../content/schemas/config.ts';
import type { PaletteSample } from './palette.ts';

/** HDR exposure before bloom and tone mapping (the palette's per-time-of-day exposure). */
class ExposureEffect extends Effect {
  constructor() {
    super('ExposureEffect', /* glsl */ `
uniform float exposure;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = vec4(inputColor.rgb * exposure, inputColor.a);
}`, { uniforms: new Map([['exposure', new THREE.Uniform(1)]]) });
  }
  set exposure(v: number) {
    this.uniforms.get('exposure')!.value = v;
  }
}

/**
 * Display-referred colour grade after tone mapping, interpolated from the palette by sun
 * elevation (plan §4.2 item 9: warm dusk, cool night). A parametric grade instead of 3D
 * LUT textures, so it is tweakable in config.yaml (§0.22).
 */
class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', /* glsl */ `
uniform vec3 tint;
uniform float saturation;
uniform float contrast;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb * tint;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, saturation);
  c = (c - 0.18) * contrast + 0.18;
  outputColor = vec4(max(c, 0.0), inputColor.a);
}`, {
      uniforms: new Map<string, THREE.Uniform>([
        ['tint', new THREE.Uniform(new THREE.Color(1, 1, 1))],
        ['saturation', new THREE.Uniform(1)],
        ['contrast', new THREE.Uniform(1)],
      ]),
    });
  }
  set(p: PaletteSample): void {
    (this.uniforms.get('tint')!.value as THREE.Color).setRGB(...p.gradeTint, THREE.SRGBColorSpace);
    this.uniforms.get('saturation')!.value = p.saturation;
    this.uniforms.get('contrast')!.value = p.contrast;
  }
}

/**
 * One merged effect pass (plan §4.2 item 9): exposure → bloom → AgX tone mapping → grade →
 * vignette → grain. The renderer itself does no tone mapping, so the scene stays HDR.
 */
export class Post {
  readonly composer: EffectComposer;
  private readonly exposure = new ExposureEffect();
  private readonly grade = new GradeEffect();
  readonly bloom: BloomEffect;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, a: Atmosphere) {
    renderer.toneMapping = THREE.NoToneMapping;
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new BloomEffect({ luminanceThreshold: a.bloom.threshold, luminanceSmoothing: a.bloom.smoothing, intensity: a.bloom.intensity, mipmapBlur: true });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    const vignette = new VignetteEffect({ offset: 0.3, darkness: a.vignette });
    const grain = new NoiseEffect({ premultiply: true, blendFunction: BlendFunction.SCREEN });
    grain.blendMode.opacity.value = a.grain;
    this.composer.addPass(new EffectPass(camera, this.exposure, this.bloom, tone, this.grade, vignette, grain));
  }

  update(p: PaletteSample): void {
    this.exposure.exposure = p.exposure;
    this.grade.set(p);
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h, false);
  }

  render(dt: number): void {
    this.composer.render(dt);
  }
}
