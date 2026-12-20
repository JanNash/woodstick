import * as THREE from 'three';
import type { PaletteSample } from './palette.ts';

/** Unit direction from sky azimuth (clockwise from north) and elevation. North = −Z, east = +X. */
export function skyDirection(azimuthDeg: number, elevationDeg: number, out = new THREE.Vector3()): THREE.Vector3 {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

const vertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always at the far plane
}`;

const fragment = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunVisible;
uniform vec3 uMoonDir;
uniform float uMoonPhase;   // 0 new, 0.5 full
uniform float uMoonVisible;
varying vec3 vDir;

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.45));
  // Below the horizon: fade to a darkened horizon colour (hidden by terrain mostly).
  col = mix(col, uHorizon * 0.35, smoothstep(0.0, -0.25, h));

  // Warm glow around the sun azimuth, strongest near the horizon (golden hour).
  float cosSun = dot(d, uSunDir);
  float glow = pow(max(cosSun, 0.0), 6.0) * 0.55 + pow(max(cosSun, 0.0), 64.0) * 0.6;
  float horizonBoost = 1.0 - smoothstep(0.0, 0.5, abs(uSunDir.y));
  col += uSunColor * glow * (0.35 + horizonBoost) * uSunVisible;
  // Sun disc (~0.53° plus a soft edge).
  float disc = smoothstep(0.99990, 0.99996, cosSun);
  col += uSunColor * disc * 6.0 * uSunVisible;

  // Moon disc with phase shading (lit side faces the sun).
  float cosMoon = dot(d, uMoonDir);
  float r = 0.0095; // angular radius in radians (enlarged for readability)
  if (cosMoon > cos(r) && uMoonVisible > 0.0) {
    vec3 right = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)) + 1e-5);
    vec3 up = normalize(cross(right, uMoonDir));
    vec3 toSun = normalize(uSunDir - uMoonDir * dot(uSunDir, uMoonDir) + 1e-5);
    vec2 p = vec2(dot(d - uMoonDir, right), dot(d - uMoonDir, up)) / r;
    float z = sqrt(max(0.0, 1.0 - dot(p, p)));
    vec2 s2 = vec2(dot(toSun, right), dot(toSun, up));
    float a = uMoonPhase * 6.2831853;
    vec3 L = vec3(normalize(s2 + 1e-5) * sin(a), -cos(a));
    float lit = smoothstep(-0.05, 0.05, dot(vec3(p, z), L));
    float edge = smoothstep(1.0, 0.9, length(p));
    col = mix(col, vec3(0.92, 0.9, 0.84) * (0.08 + 0.92 * lit), edge * uMoonVisible);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const STAR_VERTEX = /* glsl */ `
attribute float aSize;
attribute float aPhase;
uniform float uTime;
uniform float uVisible;
varying float vAlpha;
void main() {
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
  float tw = 0.75 + 0.25 * sin(uTime * (1.3 + aPhase * 2.0) + aPhase * 40.0);
  // Fainter near the horizon (extinction through more air).
  float h = normalize(position).y;
  vAlpha = uVisible * tw * smoothstep(0.0, 0.25, h);
  gl_PointSize = aSize;
}`;

const STAR_FRAGMENT = /* glsl */ `
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(c)) * vAlpha;
  gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * 2.0 * a, a);
}`;

/** Stars (plan §4.2 item 2): a Points cloud on the upper sky that fades in below −6°. */
function createStars(count: number): { points: THREE.Points; uniforms: { uTime: { value: number }; uVisible: { value: number } } } {
  const pos = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const phase = new Float32Array(count);
  // Deterministic layout (a fixed sky): a simple LCG.
  let seed = 1969;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < count; i++) {
    const y = rnd() * 0.98 + 0.02;
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r * 900, y * 900, Math.sin(a) * r * 900], i * 3);
    const m = rnd();
    size[i] = 1 + 2.6 * m * m * m;
    phase[i] = rnd();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  const uniforms = { uTime: { value: 0 }, uVisible: { value: 0 } };
  const mat = new THREE.ShaderMaterial({ vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = -1;
  points.name = 'stars';
  return { points, uniforms };
}

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly stars: THREE.Points;
  private readonly starUniforms: { uTime: { value: number }; uVisible: { value: number } };
  private readonly uniforms = {
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
    uSunVisible: { value: 1 },
    uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonPhase: { value: 0.1 },
    uMoonVisible: { value: 0 },
  };

  constructor(starCount = 1800) {
    const st = createStars(starCount);
    this.stars = st.points;
    this.starUniforms = st.uniforms;
    const mat = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.name = 'sky';
  }

  update(p: PaletteSample, sunDir: THREE.Vector3, sunElevation: number, moonDir: THREE.Vector3, moonPhase: number, moonElevation: number, cameraPos: THREE.Vector3): void {
    const u = this.uniforms;
    u.uZenith.value.setRGB(...p.skyZenith, THREE.SRGBColorSpace);
    u.uHorizon.value.setRGB(...p.skyHorizon, THREE.SRGBColorSpace);
    u.uSunColor.value.setRGB(...p.sunColor, THREE.SRGBColorSpace);
    u.uSunDir.value.copy(sunDir);
    u.uSunVisible.value = THREE.MathUtils.smoothstep(sunElevation, -4, 1);
    u.uMoonDir.value.copy(moonDir);
    u.uMoonPhase.value = moonPhase;
    u.uMoonVisible.value = THREE.MathUtils.smoothstep(moonElevation, -1, 1);
    this.mesh.position.copy(cameraPos);
    this.stars.position.copy(cameraPos);
    // Stars appear in nautical twilight and are fully out by astronomical night.
    this.starUniforms.uVisible.value = 1 - THREE.MathUtils.smoothstep(sunElevation, -14, -6);
    this.starUniforms.uTime.value = performance.now() / 1000;
  }
}
