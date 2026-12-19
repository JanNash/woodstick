/**
 * Procedural poses (plan §4.1): each is (t, params) → joint rotations. M5 has idle, sit,
 * strum and talk; walk, dance, sleep and play arrive in M6.
 */
import { makeValueNoise2D } from '../../core/noise.ts';
import { JOINTS, type Joint, type Pose, type Proportions, type Rot } from './skeleton.ts';

export const POSE_NAMES = ['idle', 'sit', 'strum', 'talk'] as const;
export type PoseName = (typeof POSE_NAMES)[number];

export interface PoseParams {
  /** Per-figure seed: desynchronises noise and gestures. */
  seed: string;
  proportions: Proportions;
  /** Beats since the figure's music started (strum): integer part = beat number. */
  beat?: number;
}

const TAU = 2 * Math.PI;
const noiseCache = new Map<string, (x: number, z: number) => number>();
/** Seeded 1D value noise in [−1, 1], per figure and channel. */
function noise(seed: string, channel: number, t: number): number {
  let n = noiseCache.get(seed);
  if (!n) {
    n = makeValueNoise2D(seed);
    noiseCache.set(seed, n);
  }
  return n(t, channel * 17.31) * 2 - 1;
}

function idle(t: number, p: PoseParams): Pose {
  const s = p.seed;
  return {
    pelvisY: p.proportions.pelvisY,
    rot: {
      // Breathing at 0.25 Hz, slow weight shifts, occasional head turns.
      pelvis: [0, 0.1 * noise(s, 1, t * 0.1), 0.03 * noise(s, 2, t * 0.15)],
      spine: [0.02 * Math.sin(TAU * 0.25 * t), 0, -0.02 * noise(s, 2, t * 0.15)],
      head: [0.05 * noise(s, 3, t * 0.2), 0.5 * noise(s, 4, t * 0.12), 0],
      shoulderL: [0.05, 0, -0.08],
      shoulderR: [0.05, 0, 0.08],
      elbowL: [0.15, 0, 0],
      elbowR: [0.15, 0, 0],
      hipL: [0, 0, -0.03],
      hipR: [0, 0, 0.03],
    },
  };
}

/** Cross-legged on the ground, swaying a little, hands on knees. */
function sit(t: number, p: PoseParams): Pose {
  const s = p.seed;
  const sway = Math.sin(TAU * (0.18 * t + (noise(s, 9, 0.5) + 1)));
  return {
    pelvisY: 0.055 * p.proportions.height,
    rot: {
      pelvis: [0, 0, 0],
      spine: [-0.12 + 0.02 * Math.sin(TAU * 0.25 * t), 0.05 * noise(s, 5, t * 0.1), 0.04 * sway],
      head: [0.1 + 0.05 * noise(s, 3, t * 0.2), 0.35 * noise(s, 4, t * 0.1), 0],
      // Thighs forward and splayed; shins folded back across.
      hipL: [1.45, 0, -0.7],
      hipR: [1.45, 0, 0.7],
      kneeL: [0, 0, 2.3],
      kneeR: [0, 0, -2.3],
      // Feet lie flat on their outer edges.
      footL: [-1.2, 0, 0],
      footR: [-1.2, 0, 0],
      shoulderL: [0.55, 0, -0.2],
      shoulderR: [0.55, 0, 0.2],
      elbowL: [0.7, 0, 0],
      elbowR: [0.7, 0, 0],
    },
  };
}

/**
 * Strumming in time with `beat` (plan M5 AC). The music sounds a down-strum on each beat
 * and an up-strum on the "and", so the hand crosses the strings (mid-stroke) moving down
 * on the beat and moving up halfway between beats. +1 = top of the stroke, −1 = bottom.
 * The fretting arm reaches to the neck and the head nods on the beat.
 */
export function strumAngle(beat: number): number {
  return -Math.sin(TAU * beat);
}

function strum(t: number, p: PoseParams): Pose {
  const base = sit(t, p);
  const beat = p.beat ?? t * 1.5;
  const stroke = strumAngle(beat); // 0 and falling on the beat
  const nod = Math.max(0, Math.cos(TAU * beat)) ** 6;
  return {
    pelvisY: base.pelvisY,
    rot: {
      ...base.rot,
      spine: [-0.05, 0, 0],
      head: [0.25 + 0.1 * nod, -0.2, 0],
      // Right arm over the guitar body; the elbow swings the hand across the strings.
      shoulderR: [0.75, 0, 0.35],
      elbowR: [1.25 + 0.4 * stroke, 0, -0.25],
      // Left arm out to the guitar neck on the figure's left.
      shoulderL: [1.1, 0, -0.9],
      elbowL: [0.9, 0, 0.4],
    },
  };
}

/**
 * Talking: gesture bursts (hands up, out, back) every ~1–2 s with eased motion, head turns
 * towards neighbours. Timing comes from per-figure noise, so talkers never move in sync.
 */
function talk(t: number, p: PoseParams): Pose {
  const base = sit(t, p);
  const s = p.seed;
  // Burst envelope: noise above a threshold, so arms rest between gestures.
  const burst = (ch: number) => {
    const g = Math.min(1, Math.max(0, noise(s, ch, t * 0.6) - 0.05) / 0.45);
    return g * g * (3 - 2 * g); // eased in and out
  };
  const gl = burst(20);
  const gr = burst(21);
  return {
    pelvisY: base.pelvisY,
    rot: {
      ...base.rot,
      head: [0.05 + 0.1 * noise(s, 3, t * 0.4), 0.7 * noise(s, 22, t * 0.3), 0.08 * noise(s, 23, t * 0.5)],
      shoulderL: [0.55 + 1.5 * gl * (0.6 + 0.4 * noise(s, 24, t * 1.1)), 0, -0.2 - 0.5 * gl * (0.5 + 0.5 * noise(s, 25, t))],
      elbowL: [0.7 + 1.3 * gl, 0, 0],
      shoulderR: [0.55 + 1.5 * gr * (0.6 + 0.4 * noise(s, 26, t * 1.1)), 0, 0.2 + 0.5 * gr * (0.5 + 0.5 * noise(s, 27, t))],
      elbowR: [0.7 + 1.3 * gr, 0, 0],
    },
  };
}

const POSES: Record<PoseName, (t: number, p: PoseParams) => Pose> = { idle, sit, strum, talk };

export function evaluatePose(name: PoseName, t: number, params: PoseParams): Pose {
  return POSES[name](t, params);
}

/** Activity → pose (M5). */
export function poseForActivity(activity: string): PoseName {
  return activity === 'strum' ? 'strum' : activity === 'talk' ? 'talk' : activity === 'sit' ? 'sit' : 'idle';
}

/** Per-joint linear blend of Euler angles (poses stay close, so this is smooth enough). */
export function blendPoses(a: Pose, b: Pose, w: number): Pose {
  const rot: Partial<Record<Joint, Rot>> = {};
  for (const j of JOINTS) {
    const ra = a.rot[j], rb = b.rot[j];
    if (!ra && !rb) continue;
    const x = ra ?? [0, 0, 0], y = rb ?? [0, 0, 0];
    rot[j] = [x[0] + (y[0] - x[0]) * w, x[1] + (y[1] - x[1]) * w, x[2] + (y[2] - x[2]) * w];
  }
  return { pelvisY: a.pelvisY + (b.pelvisY - a.pelvisY) * w, rot };
}

/** Crossfade length between poses (plan §4.1). */
export const BLEND_SECONDS = 0.3;
