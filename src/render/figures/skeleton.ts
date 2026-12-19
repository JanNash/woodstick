/**
 * Stick-figure rig (plan §4.1): 15 joints, proportions from `height` and `build`, forward
 * kinematics from a pose's local joint rotations. The figure stands at the origin facing
 * −Z (yaw 0, like the player); its left is −X.
 */
import * as THREE from 'three';

export const JOINTS = ['pelvis', 'spine', 'neck', 'head', 'shoulderL', 'elbowL', 'handL', 'shoulderR', 'elbowR', 'handR', 'hipL', 'kneeL', 'footL', 'hipR', 'kneeR', 'footR'] as const;
export type Joint = (typeof JOINTS)[number];

/** Euler XYZ, radians. */
export type Rot = readonly [number, number, number];

export interface Pose {
  /** Pelvis height above the ground, metres. */
  pelvisY: number;
  /** Local rotations; missing joints are 0. `pelvis` rotates the whole body. */
  rot: Partial<Record<Joint, Rot>>;
}

export interface Proportions {
  height: number;
  pelvisY: number;
  spine: number;
  neck: number;
  headR: number;
  shoulderW: number;
  hipW: number;
  upperArm: number;
  foreArm: number;
  thigh: number;
  shin: number;
  foot: number;
  limbR: number;
  torsoR: number;
}

export function proportions(height: number, build: number): Proportions {
  const h = height;
  return {
    height: h,
    pelvisY: 0.52 * h,
    spine: 0.29 * h,
    neck: 0.045 * h,
    // Short figures get relatively rounder heads.
    headR: 0.062 * h * (1 + 0.25 * (1.75 - h)),
    shoulderW: 0.105 * h * (0.85 + 0.4 * build),
    hipW: 0.055 * h * (0.8 + 0.6 * build),
    upperArm: 0.17 * h,
    foreArm: 0.165 * h,
    thigh: 0.25 * h,
    shin: 0.25 * h,
    foot: 0.07 * h,
    limbR: 0.012 * h * (0.8 + 0.9 * build),
    torsoR: 0.02 * h * (0.8 + 1.6 * build),
  };
}

/** Segments drawn as capsules: [from joint/point, to joint/point]. 14 per figure. */
export const SEGMENTS = [
  ['pelvis', 'neck'],
  ['neck', 'head'],
  ['shoulderL', 'shoulderR'],
  ['hipL', 'hipR'],
  ['shoulderL', 'elbowL'],
  ['elbowL', 'handL'],
  ['shoulderR', 'elbowR'],
  ['elbowR', 'handR'],
  ['hipL', 'kneeL'],
  ['kneeL', 'footL'],
  ['hipR', 'kneeR'],
  ['kneeR', 'footR'],
  ['footL', 'toeL'],
  ['footR', 'toeR'],
] as const;
export const SEGMENTS_PER_FIGURE = SEGMENTS.length;

type Point = Joint | 'toeL' | 'toeR';

interface Node {
  name: Point;
  parent: Point | null;
  offset: (p: Proportions) => [number, number, number];
  rotates: boolean;
}

const NODES: Node[] = [
  { name: 'pelvis', parent: null, offset: (p) => [0, p.pelvisY, 0], rotates: true },
  { name: 'spine', parent: 'pelvis', offset: () => [0, 0, 0], rotates: true },
  { name: 'neck', parent: 'spine', offset: (p) => [0, p.spine, 0], rotates: true },
  { name: 'head', parent: 'neck', offset: (p) => [0, p.neck, 0], rotates: true },
  { name: 'shoulderL', parent: 'spine', offset: (p) => [-p.shoulderW, p.spine * 0.93, 0], rotates: true },
  { name: 'elbowL', parent: 'shoulderL', offset: (p) => [0, -p.upperArm, 0], rotates: true },
  { name: 'handL', parent: 'elbowL', offset: (p) => [0, -p.foreArm, 0], rotates: true },
  { name: 'shoulderR', parent: 'spine', offset: (p) => [p.shoulderW, p.spine * 0.93, 0], rotates: true },
  { name: 'elbowR', parent: 'shoulderR', offset: (p) => [0, -p.upperArm, 0], rotates: true },
  { name: 'handR', parent: 'elbowR', offset: (p) => [0, -p.foreArm, 0], rotates: true },
  { name: 'hipL', parent: 'pelvis', offset: (p) => [-p.hipW, 0, 0], rotates: true },
  { name: 'kneeL', parent: 'hipL', offset: (p) => [0, -p.thigh, 0], rotates: true },
  { name: 'footL', parent: 'kneeL', offset: (p) => [0, -p.shin, 0], rotates: true },
  { name: 'toeL', parent: 'footL', offset: (p) => [0, 0, -p.foot], rotates: false },
  { name: 'hipR', parent: 'pelvis', offset: (p) => [p.hipW, 0, 0], rotates: true },
  { name: 'kneeR', parent: 'hipR', offset: (p) => [0, -p.thigh, 0], rotates: true },
  { name: 'footR', parent: 'kneeR', offset: (p) => [0, -p.shin, 0], rotates: true },
  { name: 'toeR', parent: 'footR', offset: (p) => [0, 0, -p.foot], rotates: false },
];

/** Joint frames in figure space (reused between calls; copy what you keep). */
export class Rig {
  readonly frames = new Map<Point, THREE.Matrix4>(NODES.map((n) => [n.name, new THREE.Matrix4()]));
  private readonly euler = new THREE.Euler();
  private readonly local = new THREE.Matrix4();
  private readonly rotM = new THREE.Matrix4();

  /** Forward kinematics: world (figure-space) frame of every joint. */
  solve(p: Proportions, pose: Pose): void {
    for (const n of NODES) {
      const [ox, oy, oz] = n.offset(p);
      this.local.makeTranslation(ox, n.name === 'pelvis' ? pose.pelvisY : oy, oz);
      const r = n.rotates ? pose.rot[n.name as Joint] : undefined;
      if (r) {
        this.euler.set(r[0], r[1], r[2], 'XYZ');
        this.local.multiply(this.rotM.makeRotationFromEuler(this.euler));
      }
      const out = this.frames.get(n.name)!;
      if (n.parent) out.multiplyMatrices(this.frames.get(n.parent)!, this.local);
      else out.copy(this.local);
    }
  }

  position(name: Point, out: THREE.Vector3): THREE.Vector3 {
    return out.setFromMatrixPosition(this.frames.get(name)!);
  }
}
