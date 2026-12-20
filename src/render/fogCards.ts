import * as THREE from 'three';

/**
 * Fake volumetrics (plan §4.2 item 4): a few large, soft, camera-facing cards of drifting
 * noise lying low over the field, visible around dawn and dusk only.
 */

const VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vDist;
void main() {
  vUv = uv;
  vec3 center = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 toCam = cameraPosition - center;
  toCam.y = 0.0;
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + 1e-5);
  vec3 world = center + right * position.x + vec3(0.0, position.y, 0.0);
  vDist = distance(cameraPosition, world);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uSeed;
varying vec2 vUv;
varying float vDist;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
void main() {
  vec2 p = vec2(vUv.x * 5.0 + uTime * 0.02 + uSeed, vUv.y * 1.5);
  float n = vnoise(p) * 0.6 + vnoise(p * 2.3 + 7.0) * 0.4;
  // Soft at every edge, thickest near the ground; fade out close to the camera.
  float edges = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(1.0, 0.2, vUv.y) * smoothstep(0.0, 0.08, vUv.y);
  float near = smoothstep(4.0, 25.0, vDist);
  float a = edges * near * smoothstep(0.25, 0.8, n) * uOpacity;
  gl_FragColor = vec4(uColor, a);
}`;

export class FogCards {
  readonly group = new THREE.Group();
  private readonly uniforms: { uColor: { value: THREE.Color }; uOpacity: { value: number }; uTime: { value: number } };

  /** areas: the map's areas in world metres; two cards lie across each (plan: no positions in code). */
  constructor(areas: readonly { x: number; z: number; radius: number }[], heightAt: (x: number, z: number) => number) {
    this.group.name = 'fog-cards';
    this.uniforms = { uColor: { value: new THREE.Color() }, uOpacity: { value: 0 }, uTime: { value: 0 } };
    const cards = areas.flatMap((a) => [-1, 1].map((s) => [a.x + s * a.radius * 0.35, a.z + s * a.radius * 0.2, Math.min(70, a.radius * 1.6)] as const));
    cards.forEach(([x, z, w], i) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: { ...this.uniforms, uSeed: { value: i * 3.7 } },
        transparent: true,
        depthWrite: false,
        fog: false,
      });
      const card = new THREE.Mesh(new THREE.PlaneGeometry(w, 7).translate(0, 2.8, 0), mat);
      card.position.set(x, heightAt(x, z) - 0.5, z);
      card.frustumCulled = false;
      card.renderOrder = 1;
      this.group.add(card);
    });
  }

  /** Mist only around sunrise and sunset (sun between about −8° and +10°). */
  update(seconds: number, sunElevation: number, fogColor: readonly [number, number, number], sunColor: readonly [number, number, number]): void {
    const w = THREE.MathUtils.smoothstep(sunElevation, -10, -3) * (1 - THREE.MathUtils.smoothstep(sunElevation, 4, 12));
    this.uniforms.uOpacity.value = 0.55 * w;
    this.uniforms.uTime.value = seconds;
    const c = this.uniforms.uColor.value.setRGB(...fogColor, THREE.SRGBColorSpace);
    c.lerp(new THREE.Color().setRGB(...sunColor, THREE.SRGBColorSpace), 0.25);
  }
}
