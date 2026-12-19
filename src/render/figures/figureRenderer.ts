/**
 * Instanced stick-figure renderer (plan §4.1): one InstancedMesh for every limb of every
 * figure, one for heads and one per prop kind, so draw calls don't grow with the number of
 * figures. Poses are computed in JS each frame (forward kinematics) and written into fixed
 * instance slots: figure i always owns the same slots.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BLEND_SECONDS, blendPoses, evaluatePose, poseForActivity, type PoseName } from './poses.ts';
import { proportions, Rig, SEGMENTS, SEGMENTS_PER_FIGURE, type Proportions } from './skeleton.ts';

export interface FigureLook {
  height: number;
  build: number;
  hair: 'none' | 'short' | 'long' | 'afro';
  tint: string;
  prop: 'none' | 'guitar' | 'hat' | 'cup';
}

export interface FigureSpec {
  id: string;
  look: FigureLook;
  /** Beats heard so far for this figure's music (strum sync); null = use its own clock. */
  beat?: () => number | null;
  /** Beats per minute when `beat` gives nothing. */
  bpm?: number;
}

export interface FigureState {
  present: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  activity: string;
}

/** Full pose updates within this distance; beyond it 15 Hz, staggered (plan §4.1 LOD). */
const NEAR_M = 30;
const FAR_HZ = 15;

const BODY = new THREE.Color('#2b2520');
const GUITAR = new THREE.Color('#5b3a20');

interface Figure {
  spec: FigureSpec;
  p: Proportions;
  pose: PoseName;
  prevPose: PoseName;
  blendStart: number;
  lastUpdate: number;
  visible: boolean;
  tint: THREE.Color;
  /** Slot in each prop mesh, or −1: prop meshes only have slots for figures that use them. */
  hairSlot: number;
  hatSlot: number;
  guitarSlot: number;
  cupSlot: number;
}

export class FigureRenderer {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshLambertMaterial;
  private readonly rim = { value: new THREE.Color(0, 0, 0) };
  private readonly limbs: THREE.InstancedMesh;
  private readonly heads: THREE.InstancedMesh;
  private readonly hair: THREE.InstancedMesh;
  private readonly hats: THREE.InstancedMesh;
  private readonly guitars: THREE.InstancedMesh;
  private readonly cups: THREE.InstancedMesh;
  private readonly figures: Figure[] = [];
  private readonly rig = new Rig();
  private readonly capacity: number;
  /** Milliseconds spent in the last update (F3). */
  lastUpdateMs = 0;
  updatedLastFrame = 0;

  // Scratch.
  private readonly m = new THREE.Matrix4();
  private readonly world = new THREE.Matrix4();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly local = new THREE.Matrix4();

  constructor(capacity: number) {
    this.capacity = capacity;
    this.group.name = 'figures';
    this.material = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    // Fresnel rim (plan §4.1): silhouettes pick up the key light's colour at the edges.
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = this.rim;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRimNormal;\nvarying vec3 vRimView;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvRimNormal = normalize(transformedNormal);\nvRimView = -mvPosition.xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nvarying vec3 vRimNormal;\nvarying vec3 vRimView;')
        .replace(
          '#include <opaque_fragment>',
          'float rimF = 1.0 - clamp(dot(normalize(vRimNormal), normalize(vRimView)), 0.0, 1.0);\noutgoingLight += uRimColor * diffuseColor.rgb * pow(rimF, 3.0);\n#include <opaque_fragment>',
        );
    };
    const make = (geo: THREE.BufferGeometry, count: number, name: string) => {
      const mesh = new THREE.InstancedMesh(geo, this.material, count);
      mesh.name = name;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      for (let i = 0; i < count; i++) {
        mesh.setMatrixAt(i, this.zero);
        mesh.setColorAt(i, BODY);
      }
      mesh.count = 0;
      this.group.add(mesh);
      return mesh;
    };
    this.limbs = make(new THREE.CapsuleGeometry(0.5, 1, 1, 5), capacity * SEGMENTS_PER_FIGURE, 'figure-limbs');
    this.heads = make(new THREE.IcosahedronGeometry(1, 1), capacity, 'figure-heads');
    this.hair = make(new THREE.IcosahedronGeometry(1, 1), capacity, 'figure-hair');
    this.hats = make(hatGeometry(), capacity, 'figure-hats');
    this.guitars = make(guitarGeometry(), capacity, 'figure-guitars');
    this.cups = make(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 8), capacity, 'figure-cups');
  }

  get count(): number {
    return this.figures.length;
  }

  add(spec: FigureSpec): number {
    if (this.figures.length >= this.capacity) throw new Error(`Figure capacity ${this.capacity} reached`);
    const i = this.figures.length;
    const tint = BODY.clone().lerp(new THREE.Color(spec.look.tint), 0.35);
    const look = spec.look;
    const slot = (mesh: THREE.InstancedMesh, used: boolean) => (used ? mesh.count++ : -1);
    const f: Figure = {
      spec, p: proportions(look.height, look.build), pose: 'idle', prevPose: 'idle', blendStart: -Infinity, lastUpdate: -Infinity, visible: false, tint,
      hairSlot: slot(this.hair, look.hair !== 'none'),
      hatSlot: slot(this.hats, look.prop === 'hat'),
      guitarSlot: slot(this.guitars, look.prop === 'guitar'),
      cupSlot: slot(this.cups, look.prop === 'cup'),
    };
    this.figures.push(f);
    for (let k = 0; k < SEGMENTS_PER_FIGURE; k++) this.limbs.setColorAt(i * SEGMENTS_PER_FIGURE + k, tint);
    if (f.guitarSlot >= 0) this.guitars.setColorAt(f.guitarSlot, GUITAR);
    if (f.hatSlot >= 0) this.hats.setColorAt(f.hatSlot, tint);
    for (const mesh of [this.limbs, this.guitars, this.hats]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    // Draw only slots that belong to figures.
    this.limbs.count = this.figures.length * SEGMENTS_PER_FIGURE;
    this.heads.count = this.figures.length;
    return i;
  }

  /** Rim colour (key light colour × strength). */
  setRim(color: THREE.Color): void {
    this.rim.value.copy(color);
  }

  /** `time`: real seconds (animation tempo is real time, not festival time). */
  update(time: number, state: (index: number) => FigureState, camera: THREE.Vector3): void {
    const t0 = performance.now();
    let updated = 0;
    for (let i = 0; i < this.figures.length; i++) {
      const f = this.figures[i]!;
      const st = state(i);
      if (!st.present) {
        if (f.visible) this.hide(i);
        continue;
      }
      const pose = poseForActivity(st.activity);
      if (pose !== f.pose) {
        f.prevPose = f.visible ? f.pose : pose;
        f.pose = pose;
        f.blendStart = time;
      }
      const d = Math.hypot(st.x - camera.x, st.z - camera.z);
      const blending = time - f.blendStart < BLEND_SECONDS;
      if (f.visible && d > NEAR_M && !blending && time - f.lastUpdate < 1 / FAR_HZ) continue;
      f.lastUpdate = time;
      f.visible = true;
      this.write(i, f, st, time);
      updated++;
    }
    for (const mesh of [this.limbs, this.heads, this.hair, this.hats, this.guitars, this.cups]) mesh.instanceMatrix.needsUpdate = true;
    this.updatedLastFrame = updated;
    this.lastUpdateMs = performance.now() - t0;
  }

  private write(i: number, f: Figure, st: FigureState, time: number): void {
    const p = f.p;
    const beat = f.spec.beat?.() ?? (f.spec.bpm ? (time * f.spec.bpm) / 60 : undefined);
    const params = { seed: f.spec.id, proportions: p, beat: beat ?? undefined };
    let pose = evaluatePose(f.pose, time, params);
    const w = (time - f.blendStart) / BLEND_SECONDS;
    if (w < 1 && f.prevPose !== f.pose) pose = blendPoses(evaluatePose(f.prevPose, time, params), pose, Math.max(0, w));
    this.rig.solve(p, pose);
    this.world.makeRotationY(st.yaw).setPosition(st.x, st.y, st.z);

    SEGMENTS.forEach(([from, to], k) => {
      this.rig.position(from, this.a);
      this.rig.position(to, this.b);
      const r = k === 0 ? p.torsoR : p.limbR;
      this.segment(this.a, this.b, r, this.m);
      this.limbs.setMatrixAt(i * SEGMENTS_PER_FIGURE + k, this.m.premultiply(this.world));
    });

    const head = this.rig.frames.get('head')!;
    const r = p.headR;
    this.attach(this.heads, i, head, 0, r * 0.95, 0, r, r * 1.08, r);
    const look = f.spec.look;
    if (look.hair === 'short') this.attach(this.hair, f.hairSlot, head, 0, r * 1.2, 0.012, r * 1.04, r * 0.7, r * 1.04);
    else if (look.hair === 'long') this.attach(this.hair, f.hairSlot, head, 0, r * 0.55, 0.05, r * 1.08, r * 1.55, r * 0.95);
    else if (look.hair === 'afro') this.attach(this.hair, f.hairSlot, head, 0, r * 1.25, 0.02, r * 1.6, r * 1.5, r * 1.6);
    if (f.hatSlot >= 0) this.attach(this.hats, f.hatSlot, head, 0, r * 1.75, 0, r * 1.1, r * 1.1, r * 1.1);
    if (f.guitarSlot >= 0) {
      // On the lap, in front of the belly, neck to the figure's left and slightly up.
      this.local.makeRotationZ(-0.45).setPosition(-0.04, p.spine * 0.22, -0.17);
      this.m.multiplyMatrices(this.rig.frames.get('spine')!, this.local).premultiply(this.world);
      this.guitars.setMatrixAt(f.guitarSlot, this.m);
    }
    if (f.cupSlot >= 0) this.attach(this.cups, f.cupSlot, this.rig.frames.get('handR')!, 0, -0.03, 0, 1, 1, 1);
  }

  /** Instance matrix = world × joint frame × T(x, y, z) × S(sx, sy, sz). */
  private attach(mesh: THREE.InstancedMesh, i: number, frame: THREE.Matrix4, x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
    this.local.makeScale(sx, sy, sz).setPosition(x, y, z);
    this.m.multiplyMatrices(frame, this.local).premultiply(this.world);
    mesh.setMatrixAt(i, this.m);
  }

  /** Capsule (radius 0.5, extent ±1 on Y) stretched between a and b with radius r. */
  private segment(a: THREE.Vector3, b: THREE.Vector3, r: number, out: THREE.Matrix4): void {
    this.dir.subVectors(b, a);
    const len = this.dir.length();
    this.mid.addVectors(a, b).multiplyScalar(0.5);
    if (len < 1e-6) this.q.identity();
    else this.q.setFromUnitVectors(this.up, this.dir.multiplyScalar(1 / len));
    this.s.set(2 * r, Math.max(len, 2 * r) / 2, 2 * r);
    out.compose(this.mid, this.q, this.s);
  }

  private hide(i: number): void {
    const f = this.figures[i]!;
    f.visible = false;
    for (let k = 0; k < SEGMENTS_PER_FIGURE; k++) this.limbs.setMatrixAt(i * SEGMENTS_PER_FIGURE + k, this.zero);
    this.heads.setMatrixAt(i, this.zero);
    const slots: [THREE.InstancedMesh, number][] = [[this.hair, f.hairSlot], [this.hats, f.hatSlot], [this.guitars, f.guitarSlot], [this.cups, f.cupSlot]];
    for (const [mesh, k] of slots) if (k >= 0) mesh.setMatrixAt(k, this.zero);
  }
}

function hatGeometry(): THREE.BufferGeometry {
  // Unit-ish: brim disc and crown; scaled by head radius.
  const parts = [new THREE.CylinderGeometry(1.7, 1.7, 0.08, 12).translate(0, -0.35, 0), new THREE.CylinderGeometry(0.9, 1.0, 0.75, 12)].map((g) => g.toNonIndexed());
  for (const g of parts) for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal') g.deleteAttribute(n);
  return mergeGeometries(parts)!;
}

function guitarGeometry(): THREE.BufferGeometry {
  // Body in the XY plane (front faces −Z), neck along −X.
  const body = new THREE.SphereGeometry(1, 8, 5).scale(0.2, 0.17, 0.05);
  const waist = new THREE.SphereGeometry(1, 8, 5).scale(0.15, 0.13, 0.05).translate(-0.2, 0, 0);
  const neck = new THREE.BoxGeometry(0.5, 0.045, 0.025).translate(-0.55, 0, -0.01);
  const head = new THREE.BoxGeometry(0.14, 0.07, 0.03).translate(-0.86, 0, -0.01);
  const parts = [body, waist, neck, head].map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of parts) for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal') g.deleteAttribute(n);
  return mergeGeometries(parts)!;
}
