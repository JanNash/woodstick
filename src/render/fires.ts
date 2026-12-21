import * as THREE from 'three';
import type { Region } from '../content/schemas/map.ts';
import type { Terrain } from '../sim/terrain.ts';

/**
 * Campfires (plan §4.2 item 5): a flame billboard, rising embers and a baked glow on the
 * ground for every campfire prop, plus the pooled point lights (fixed count) given to the
 * fires nearest the camera, with flicker. Everything is presentation only.
 */

const NOISE = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}`;

const FLAME_VERTEX = /* glsl */ `
uniform float uTime;
attribute float aSeed;
varying vec2 vUv;
varying float vSeed;
void main() {
  vUv = uv;
  vSeed = aSeed;
  // Cylindrical billboard: the quad turns about Y to face the camera.
  vec3 center = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 toCam = cameraPosition - center;
  toCam.y = 0.0;
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + 1e-5);
  vec3 world = center + right * position.x + vec3(0.0, position.y, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

const FLAME_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying float vSeed;
${NOISE}
void main() {
  vec2 uv = vUv;
  float t = uTime * 2.2 + vSeed * 10.0;
  float n = vnoise(vec2(uv.x * 4.0, uv.y * 3.0 - t)) * 0.6 + vnoise(vec2(uv.x * 9.0, uv.y * 7.0 - t * 1.7)) * 0.4;
  // Teardrop: wide at the base, narrowing upwards, licked by noise.
  float width = 0.42 * (1.0 - uv.y) + 0.04;
  float d = abs(uv.x - 0.5 + (n - 0.5) * 0.25 * uv.y) / width;
  float body = smoothstep(1.0, 0.35, d) * smoothstep(1.0, 0.55, uv.y + (n - 0.5) * 0.5);
  vec3 col = mix(vec3(0.9, 0.16, 0.02), vec3(1.0, 0.55, 0.12), smoothstep(0.2, 0.8, body * (1.0 - uv.y)));
  col = mix(col, vec3(1.0, 0.85, 0.5), smoothstep(0.9, 1.0, body) * (1.0 - uv.y) * 0.7);
  float a = body;
  // HDR: brighter than 1 so bloom picks it up.
  gl_FragColor = vec4(col * a * 1.6, a);
}`;

const EMBER_VERTEX = /* glsl */ `
uniform float uTime;
attribute vec3 aSeed; // x, z offset seed, speed
varying float vAlpha;
void main() {
  float life = fract(uTime * (0.25 + aSeed.z * 0.25) + aSeed.x * 7.0);
  vec3 p = position;
  p.y += life * (2.5 + aSeed.z * 2.0);
  p.x += sin(uTime * 1.3 + aSeed.x * 20.0) * 0.25 * life;
  p.z += cos(uTime * 1.1 + aSeed.y * 20.0) * 0.25 * life;
  vAlpha = smoothstep(0.0, 0.1, life) * (1.0 - life);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(60.0 / -mv.z, 1.0, 4.0);
}`;

const EMBER_FRAGMENT = /* glsl */ `
varying float vAlpha;
void main() {
  float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)) * vAlpha;
  gl_FragColor = vec4(vec3(1.0, 0.5, 0.15) * 4.0 * a, a);
}`;

const GLOW_FRAGMENT = /* glsl */ `
uniform float uStrength;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float a = pow(max(1.0 - r, 0.0), 2.2) * uStrength;
  gl_FragColor = vec4(vec3(0.9, 0.3, 0.06) * a, a);
}`;

const GLOW_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const EMBERS_PER_FIRE = 36;

export class Fires {
  readonly group = new THREE.Group();
  private readonly positions: THREE.Vector3[] = [];
  private readonly time = { value: 0 };
  private readonly glowStrength = { value: 1 };
  /** Which fire each pooled light is on, and its fade level. */
  private readonly slots: { fire: number; level: number }[] = [];
  private lastSeconds = -1;

  constructor(regions: readonly Region[], terrain: (regionId: string) => Terrain) {
    this.group.name = 'fires';
    const flameMat = new THREE.ShaderMaterial({ vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT, uniforms: { uTime: this.time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const emberMat = new THREE.ShaderMaterial({ vertexShader: EMBER_VERTEX, fragmentShader: EMBER_FRAGMENT, uniforms: { uTime: this.time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const glowMat = new THREE.ShaderMaterial({ vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, uniforms: { uStrength: this.glowStrength }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 });
    let k = 0;
    for (const region of regions) {
      const t = terrain(region.id);
      for (const p of region.props) {
        if (p.kind !== 'campfire') continue;
        const x = region.origin.x + p.at.x;
        const z = region.origin.z + p.at.z;
        const y = t.heightAt(x, z);
        this.positions.push(new THREE.Vector3(x, y, z));
        const flameGeo = new THREE.PlaneGeometry(0.8, 1.2).translate(0, 0.6, 0);
        flameGeo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(4).fill(k * 0.37), 1));
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.position.set(x, y + 0.1, z);
        flame.frustumCulled = false;
        const seeds = new Float32Array(EMBERS_PER_FIRE * 3);
        const pos = new Float32Array(EMBERS_PER_FIRE * 3);
        for (let i = 0; i < EMBERS_PER_FIRE; i++) {
          const h = (n: number) => (Math.sin((k * 97 + i) * 12.9898 + n * 78.233) * 43758.5453) % 1;
          seeds.set([Math.abs(h(1)), Math.abs(h(2)), Math.abs(h(3))], i * 3);
          pos.set([(Math.abs(h(4)) - 0.5) * 0.5, 0.4, (Math.abs(h(5)) - 0.5) * 0.5], i * 3);
        }
        const emberGeo = new THREE.BufferGeometry();
        emberGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        emberGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
        const embers = new THREE.Points(emberGeo, emberMat);
        embers.position.set(x, y, z);
        embers.frustumCulled = false;
        // The glow follows the slope roughly: a flat disc just above the ground.
        const glow = new THREE.Mesh(new THREE.CircleGeometry(5, 32).rotateX(-Math.PI / 2), glowMat);
        glow.position.set(x, y + 0.05, z);
        this.group.add(flame, embers, glow);
        k++;
      }
    }
  }

  /**
   * Flicker and give the pooled lights to the nearest fires. `night` (0..1) scales the
   * ground glow, which mostly matters in the dark.
   */
  update(seconds: number, camera: THREE.Vector3, lights: readonly THREE.PointLight[], night: number): void {
    const dt = this.lastSeconds < 0 ? 0 : Math.max(0, Math.min(0.25, seconds - this.lastSeconds));
    this.lastSeconds = seconds;
    this.time.value = seconds;
    this.glowStrength.value = 0.1 + 0.3 * night;
    const dist = this.positions.map((p) => p.distanceTo(camera));
    const order = dist.map((d, i) => ({ i, d })).sort((x, y) => x.d - y.d);
    lights.forEach((l, j) => {
      const slot = (this.slots[j] ??= { fire: -1, level: 0 });
      // Hysteresis (review 8): move a light only to a fire clearly nearer than its own,
      // and not taken by another light; fade out, move, fade in.
      const taken = new Set(this.slots.filter((x, k) => k !== j && x).map((x) => x.fire));
      const best = order.find((o) => !taken.has(o.i));
      let want = slot.fire;
      if (slot.fire < 0 || taken.has(slot.fire)) want = best?.i ?? -1;
      else if (best && best.i !== slot.fire && best.d + SWITCH_MARGIN < dist[slot.fire]!) want = best.i;
      if (want !== slot.fire) {
        slot.level = Math.max(0, slot.level - dt / FADE_S);
        if (slot.level === 0 || slot.fire < 0) slot.fire = want;
      } else slot.level = Math.min(1, slot.level + dt / FADE_S);
      if (slot.fire < 0) {
        l.intensity = 0;
        return;
      }
      const p = this.positions[slot.fire]!;
      const s = seconds * 7 + slot.fire * 13;
      const flicker = 0.78 + 0.12 * Math.sin(s) + 0.07 * Math.sin(s * 2.7 + 1.3) + 0.05 * Math.sin(s * 6.1 + 0.4);
      l.position.set(p.x + 0.06 * Math.sin(s * 1.9), p.y + 0.9 + 0.05 * Math.sin(s * 3.1), p.z + 0.06 * Math.cos(s * 2.3));
      l.intensity = FIRE_INTENSITY * flicker * slot.level;
      l.distance = 22;
      l.decay = 2;
    });
  }
}

/** A light moves to another fire only if that one is this much nearer (m). */
const SWITCH_MARGIN = 2;
/** Fade time when a light moves between fires (s). */
const FADE_S = 0.4;

/** Candela of a campfire's point light (three uses physical light units). */
export const FIRE_INTENSITY = 9;
