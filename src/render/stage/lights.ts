import * as THREE from 'three';
import type { StageState } from '../../sim/systems/lineup.ts';

/**
 * Stage as a beacon (plan §4.2 items 4 and 7): the pooled spot lights are follow spots on
 * the towers in front of the stage (history §4) and light the band, with additive light cones that show in the dark, and a row of
 * HDR bulbs along the roof that bloom. Replaces the M6 stopgap. The light count never
 * changes; only intensities do.
 */

const CONE_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalV;
varying vec3 vViewDir;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormalV = normalize(normalMatrix * normal);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const CONE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
uniform float uTime;
varying vec2 vUv;
varying vec3 vNormalV;
varying vec3 vViewDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
void main() {
  // Soft edges (fresnel), fading along the beam, with slowly drifting dust/smoke.
  float facing = abs(dot(normalize(vNormalV), normalize(vViewDir)));
  float edge = pow(facing, 1.6);
  float along = vUv.y; // 1 at the lamp, 0 at the far end
  float fade = smoothstep(0.0, 0.5, along) * (0.35 + 0.65 * along);
  float dust = 0.7 + 0.3 * vnoise(vec2(vUv.x * 12.0, vUv.y * 4.0 - uTime * 0.15));
  float a = edge * fade * dust * uStrength;
  gl_FragColor = vec4(uColor * a, a);
}`;

const SPOT_COLORS = ['#ffcf8a', '#fff1d6', '#ffe0b0', '#ffb0a0'];
/** Half-angle of a follow spot's beam: tight, from 30–45 m away. */
const SPOT_ANGLE = Math.PI / 30;
/** Candela of each stage spot during an act (physical light units). */
export const STAGE_SPOT_INTENSITY = 900;
/** Share of that between acts (work lights while the crew changes over). */
const CHANGEOVER_SHARE = 0.3;

export class StageLights {
  readonly group = new THREE.Group();
  private readonly lamps: THREE.Vector3[] = [];
  private readonly targets: THREE.Vector3[] = [];
  private readonly cones: THREE.Mesh[] = [];
  private readonly coneUniforms: { uColor: { value: THREE.Color }; uStrength: { value: number }; uTime: { value: number } }[] = [];
  private readonly bulbs: THREE.InstancedMesh;
  private readonly bulbMaterial: THREE.MeshBasicMaterial;
  private level = 0;

  /**
   * x, z: stage centre; deckH: deck height; w, d: deck size; rot: stage rotation (rad, 0
   * faces +Z); lamps: follow-spot positions in world metres (map.yaml stage_lights).
   */
  constructor(x: number, y: number, z: number, deckH: number, w: number, d: number, rot: number, lamps: readonly THREE.Vector3[]) {
    this.group.name = 'stage-lights';
    const toWorld = (lx: number, ly: number, lz: number) =>
      new THREE.Vector3(x + lx * Math.cos(rot) + lz * Math.sin(rot), y + ly, z - lx * Math.sin(rot) + lz * Math.cos(rot));
    lamps.forEach((lamp, i) => {
      // Spots cross over: a tower on the left lights the band right of centre, and the
      // further out the tower, the further across (stage-local x).
      const lampLx = (lamp.x - x) * Math.cos(rot) - (lamp.z - z) * Math.sin(rot);
      const target = toWorld(THREE.MathUtils.clamp(-lampLx * 0.18, -w * 0.35, w * 0.35), deckH + 0.2, d * 0.1);
      this.lamps.push(lamp.clone());
      this.targets.push(target);
      const dir = target.clone().sub(lamp);
      const len = dir.length();
      const radius = len * Math.tan(SPOT_ANGLE);
      // Open cone, apex at the lamp: uv.y runs 1 (apex) → 0 (base).
      const geo = new THREE.ConeGeometry(radius, len, 24, 1, true).translate(0, -len / 2, 0);
      const uniforms = { uColor: { value: new THREE.Color(SPOT_COLORS[i % SPOT_COLORS.length]!) }, uStrength: { value: 0 }, uTime: { value: 0 } };
      const mat = new THREE.ShaderMaterial({ vertexShader: CONE_VERTEX, fragmentShader: CONE_FRAGMENT, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const cone = new THREE.Mesh(geo, mat);
      cone.position.copy(lamp);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
      cone.frustumCulled = false;
      this.cones.push(cone);
      this.coneUniforms.push(uniforms);
      this.group.add(cone);
    });
    // Bulbs along the roof front and down the front posts.
    const spots: THREE.Vector3[] = [];
    for (let lx = -w / 2; lx <= w / 2 + 1e-6; lx += 1.2) spots.push(toWorld(lx, deckH + 9.1, d / 2 + 0.55));
    for (const sx of [-1, 1]) for (let ly = deckH + 1; ly < deckH + 9; ly += 1.2) spots.push(toWorld((sx * w) / 2, ly, d / 2 + 0.3));
    this.bulbMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(0, 0, 0), toneMapped: false, fog: false });
    this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 6, 4), this.bulbMaterial, spots.length);
    const m = new THREE.Matrix4();
    spots.forEach((p, i) => this.bulbs.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
    this.bulbs.frustumCulled = false;
    this.group.add(this.bulbs);
  }

  /** Lamp positions and targets for the pooled spot lights (set once). */
  aim(spots: readonly THREE.SpotLight[]): void {
    spots.forEach((l, i) => {
      const lamp = this.lamps[i];
      if (!lamp) return;
      l.position.copy(lamp);
      l.target.position.copy(this.targets[i]!);
      l.angle = SPOT_ANGLE;
      l.penumbra = 0.35;
      l.distance = 0;
      l.decay = 1.2;
      l.color.set(SPOT_COLORS[i % SPOT_COLORS.length]!);
    });
  }

  /**
   * Lights follow the stage: full during an act, dim at changeover, off when closed, eased
   * over about a second. `dark` (0 day … 1 night) shows the cones only when it's dark enough.
   */
  update(dt: number, seconds: number, stage: Readonly<StageState>, dark: number, spots: readonly THREE.SpotLight[]): void {
    const goal = stage.phase === 'act' ? 1 : stage.phase === 'changeover' ? CHANGEOVER_SHARE : 0;
    this.level += (goal - this.level) * (1 - Math.exp(-dt / 0.8));
    // Spots without a lamp (a map with fewer stage_lights than the pool) stay dark (review 7).
    spots.forEach((l, i) => (l.intensity = i < this.lamps.length ? STAGE_SPOT_INTENSITY * this.level : 0));
    this.coneUniforms.forEach((u) => {
      u.uStrength.value = 0.22 * this.level * dark;
      u.uTime.value = seconds;
    });
    // Bulbs: a warm glow, HDR at night so they bloom; a little dimmer by day.
    const b = (0.4 + 0.6 * Math.max(this.level, 0.35)) * (1.5 + 6 * dark);
    this.bulbMaterial.color.setRGB(1.0 * b, 0.62 * b, 0.28 * b);
  }

  /** Brightness level now (0..1), for tests and the HUD. */
  get brightness(): number {
    return this.level;
  }
}
