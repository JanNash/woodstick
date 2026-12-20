/**
 * Procedural poses (plan §4.1): each is (t, params) → joint rotations.
 * Joint conventions (figure faces −Z, left is −X): +X on a hip or shoulder swings the limb
 * forward, −X on a knee bends the shin back, −X on the spine leans forward; −Z on the left
 * shoulder (+Z on the right) lifts the arm out to the side.
 */
import { makeValueNoise2D } from '../../core/noise.ts';
import { JOINTS, type Joint, type Pose, type Proportions, type Rot } from './skeleton.ts';

export const POSE_NAMES = ['idle', 'sit', 'strum', 'talk', 'walk', 'dance', 'sleep', 'play_guitar', 'play_drums', 'play_keys', 'sing', 'play_horn', 'play_perc'] as const;
export type PoseName = (typeof POSE_NAMES)[number];

export interface PoseParams {
  /** Per-figure seed: desynchronises noise and gestures. */
  seed: string;
  proportions: Proportions;
  /** Beats since the figure's music started (strum, dance, play): integer part = beat number. */
  beat?: number;
  /** Metres walked so far: drives the walk cycle, so feet don't slide. */
  walked?: number;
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

/** Standing pelvis height with both legs bent by `k` at the knee (hips and ankles take half each). */
function standingY(p: Proportions, k = 0): number {
  return p.pelvisY - (p.thigh + p.shin) * (1 - Math.cos(k / 2));
}

/** Legs bent by k (feet stay flat under the hips). */
function bentLegs(k: number): Partial<Record<Joint, Rot>> {
  return { hipL: [k / 2, 0, -0.03], hipR: [k / 2, 0, 0.03], kneeL: [-k, 0, 0], kneeR: [-k, 0, 0], footL: [k / 2, 0, 0], footR: [k / 2, 0, 0] };
}

/** A gait cycle (two steps) covers this many body heights. */
export const GAIT_CYCLE_HEIGHTS = 0.85;

/** One leg's gait: hip angle and knee bend at gait phase q ∈ [0, 1) (stance first half). */
function legGait(q: number, stride: number, leg: number): { hip: number; knee: number; z: number } {
  if (q < 0.5) {
    // Stance: the foot moves back linearly in the body frame, i.e. stays put on the ground.
    const z = -stride + 4 * stride * q;
    return { hip: Math.asin(-z / leg), knee: -0.06, z };
  }
  // Swing: eased back to the front with the knee bending through the middle.
  const u = (q - 0.5) * 2;
  const z = stride - stride * (1 - Math.cos(Math.PI * u));
  return { hip: Math.asin(-z / leg), knee: -0.06 - 0.95 * Math.sin(Math.PI * u), z };
}

/**
 * Walking (plan §4.1): phase comes from distance walked, so feet don't slide: during
 * stance the planted foot moves back exactly as fast as the body moves forward. The
 * other leg swings through with a bent knee, arms counter-swing, and the pelvis height
 * follows the straight stance leg.
 */
function walk(t: number, p: PoseParams): Pose {
  const pr = p.proportions;
  const leg = pr.thigh + pr.shin;
  const cycle = GAIT_CYCLE_HEIGHTS * pr.height;
  const q = ((p.walked ?? 0) / cycle) % 1;
  // Each stance covers half a cycle of walking: the foot travels 2 × stride under the hip.
  const stride = cycle / 4;
  const L = legGait(q, stride, leg);
  const R = legGait((q + 0.5) % 1, stride, leg);
  const stance = q < 0.5 ? L : R;
  const sw = -L.z / stride; // +1 left leg forward … −1 back
  return {
    pelvisY: pr.pelvisY - leg * (1 - Math.cos(stance.hip)) - 0.004 * pr.height,
    rot: {
      pelvis: [0, 0.08 * sw, 0],
      spine: [-0.06, -0.12 * sw, 0],
      head: [0.04, 0.08 * sw + 0.25 * noise(p.seed, 4, t * 0.1), 0],
      hipL: [L.hip, 0, -0.03],
      hipR: [R.hip, 0, 0.03],
      kneeL: [L.knee, 0, 0],
      kneeR: [R.knee, 0, 0],
      // Keep the sole roughly level: the ankle undoes hip + knee.
      footL: [-(L.hip + L.knee) * 0.8, 0, 0],
      footR: [-(R.hip + R.knee) * 0.8, 0, 0],
      shoulderL: [-0.4 * sw, 0, -0.07],
      shoulderR: [0.4 * sw, 0, 0.07],
      elbowL: [0.3 + 0.15 * Math.max(0, -sw), 0, 0],
      elbowR: [0.3 + 0.15 * Math.max(0, sw), 0, 0],
    },
  };
}

/** Per-figure style for dancing, from the seed: 0..1 each. */
function danceStyle(seed: string): { sway: number; armsUp: number; twirl: number; offset: number } {
  const v = (ch: number) => (noise(seed, ch, 3.7) + 1) / 2;
  return { sway: 0.5 + 0.5 * v(40), armsUp: v(41), twirl: v(42) > 0.7 ? v(42) : 0, offset: v(43) };
}

/**
 * Dancing (plan §4.1): layered sines on hips, knees, shoulders and arms, roughly on the
 * act's beat, with per-figure style (sway, arms up, twirl) and phase.
 */
function dance(t: number, p: PoseParams): Pose {
  const pr = p.proportions;
  const st = danceStyle(p.seed);
  const beat = (p.beat ?? t * 1.8) + st.offset * 0.25;
  const bounce = (1 + Math.cos(TAU * beat)) / 2; // knees bend on the beat
  const k = 0.12 + 0.35 * bounce * st.sway;
  const side = Math.sin(Math.PI * beat); // once every two beats
  const up = st.armsUp * (0.6 + 0.4 * Math.sin(Math.PI * beat / 2 + st.offset * TAU));
  return {
    pelvisY: standingY(pr, k),
    rot: {
      ...bentLegs(k),
      pelvis: [0, st.twirl * 1.4 * Math.sin((TAU * beat) / 16), 0.1 * st.sway * side],
      spine: [-0.05 + 0.06 * bounce, 0.2 * side * st.sway, -0.12 * st.sway * side],
      head: [0.15 * bounce, 0.2 * side, 0.1 * side],
      shoulderL: [0.5 + 0.4 * side, 0, -(0.25 + 2.3 * up)],
      shoulderR: [0.5 - 0.4 * side, 0, 0.25 + 2.3 * up],
      elbowL: [0.5 + 0.5 * Math.sin(TAU * beat + 1), 0, 0],
      elbowR: [0.5 + 0.5 * Math.sin(TAU * beat), 0, 0],
    },
  };
}

/**
 * Asleep on the back (plan §4.1): the pelvis turns the whole body flat, face up, head
 * towards +Z (behind the figure's facing), with slow breathing.
 */
function sleep(t: number, p: PoseParams): Pose {
  const pr = p.proportions;
  const breathe = Math.sin(TAU * 0.2 * t + (noise(p.seed, 9, 0.5) + 1) * 3);
  return {
    pelvisY: pr.headR * 1.15,
    rot: {
      pelvis: [Math.PI / 2, 0, 0],
      spine: [0.01 * breathe, 0, 0],
      head: [-0.15, 0.4 * (noise(p.seed, 4, 1.3) > 0 ? 1 : -1), 0],
      shoulderL: [0, 0, -0.18],
      shoulderR: [0, 0, 0.18],
      elbowL: [0.25, 0, 0],
      elbowR: [0.25, 0, 0],
      hipL: [0, 0, -0.06],
      hipR: [0, 0, 0.06],
    },
  };
}

/** Standing base for band members: weight on both feet, knees bouncing a little on the beat. */
function bandStand(t: number, p: PoseParams, beat: number, amount: number): Pose {
  const k = 0.08 + amount * (1 + Math.cos(TAU * beat)) / 2;
  const nod = Math.max(0, Math.cos(TAU * beat)) ** 6;
  return {
    pelvisY: standingY(p.proportions, k),
    rot: {
      ...bentLegs(k),
      pelvis: [0, 0.1 * noise(p.seed, 1, t * 0.1), 0],
      spine: [-0.05, 0, 0],
      head: [0.1 + 0.12 * nod, 0.25 * noise(p.seed, 4, t * 0.15), 0],
    },
  };
}

function beatOf(t: number, p: PoseParams): number {
  return p.beat ?? t * 1.8;
}

/** Guitar or bass standing up: the strumming arm as in `strum`, on the act's beat. */
function playGuitar(t: number, p: PoseParams): Pose {
  const beat = beatOf(t, p);
  const base = bandStand(t, p, beat, 0.15);
  return {
    pelvisY: base.pelvisY,
    rot: {
      ...base.rot,
      shoulderR: [0.75, 0, 0.35],
      elbowR: [1.25 + 0.4 * strumAngle(beat), 0, -0.25],
      shoulderL: [1.1, 0, -0.9],
      elbowL: [0.9, 0, 0.4],
    },
  };
}

/** Stick down at the hit (0), up between hits (1): sin² over the hit period. */
function stickLift(phase: number): number {
  return Math.sin(Math.PI * (phase - Math.floor(phase))) ** 2;
}

/**
 * Drums, seated on a stool: the right hand plays eighths (hi-hat), the left hand hits on
 * beats 2 and 4 (snare), matching the placeholder loops' drum pattern.
 */
function playDrums(t: number, p: PoseParams): Pose {
  const pr = p.proportions;
  const beat = beatOf(t, p);
  const nod = Math.max(0, Math.cos(TAU * beat)) ** 4;
  const r = stickLift(beat * 2);
  const l = stickLift((beat - 1) / 2);
  return {
    pelvisY: pr.shin + 0.03 * pr.height,
    rot: {
      hipL: [1.5, 0, -0.25],
      hipR: [1.5, 0, 0.25],
      kneeL: [-1.5, 0, 0],
      kneeR: [-1.5, 0, 0],
      spine: [-0.12, 0, 0],
      head: [0.15 + 0.15 * nod, 0, 0],
      shoulderR: [0.55 + 0.25 * r, 0, 0.35],
      elbowR: [0.9 + 0.6 * r, 0, 0],
      shoulderL: [0.55 + 0.25 * l, 0, -0.35],
      elbowL: [0.9 + 0.6 * l, 0, 0],
    },
  };
}

/** Keys or organ: arms forward over the keyboard, fingers working, head nodding. */
function playKeys(t: number, p: PoseParams): Pose {
  const beat = beatOf(t, p);
  const base = bandStand(t, p, beat, 0.08);
  const f = 0.06 * Math.sin(TAU * 2 * beat);
  return {
    pelvisY: base.pelvisY,
    rot: {
      ...base.rot,
      spine: [-0.15, 0.05 * Math.sin(Math.PI * beat), 0],
      shoulderL: [0.75 + f, 0, -0.18],
      shoulderR: [0.75 - f, 0, 0.18],
      elbowL: [0.75, 0, 0],
      elbowR: [0.75, 0, 0],
    },
  };
}

/** Singing at the mic: left hand at the mic, right arm gesturing in bursts, swaying. */
function sing(t: number, p: PoseParams): Pose {
  const beat = beatOf(t, p);
  const base = bandStand(t, p, beat, 0.1);
  const g = Math.min(1, Math.max(0, noise(p.seed, 21, t * 0.5) - 0.1) / 0.4);
  const gest = g * g * (3 - 2 * g);
  return {
    pelvisY: base.pelvisY,
    rot: {
      ...base.rot,
      pelvis: [0, 0, 0.05 * Math.sin(Math.PI * beat)],
      head: [-0.12, 0.2 * noise(p.seed, 4, t * 0.2), 0.06 * Math.sin(Math.PI * beat)],
      // Left hand on the mic in front of the mouth (forearm about level, pointing in).
      shoulderL: [0.9, 0, 0.45],
      elbowL: [1.75, 0, 0],
      shoulderR: [0.3 + 1.4 * gest, 0, 0.15 + 0.6 * gest],
      elbowR: [0.3 + 0.8 * gest, 0, 0],
    },
  };
}

/** Horns: both hands up at the mouth, leaning back on long notes. */
function playHorn(t: number, p: PoseParams): Pose {
  const beat = beatOf(t, p);
  const base = bandStand(t, p, beat, 0.12);
  const lean = Math.max(0, Math.sin((TAU * beat) / 8));
  return {
    pelvisY: base.pelvisY,
    rot: {
      ...base.rot,
      spine: [0.02 + 0.1 * lean, 0, 0],
      head: [-0.1 - 0.1 * lean, 0, 0],
      // Upper arms forward and in, forearms up to the horn under the chin.
      shoulderL: [0.9, 0, 0.35],
      shoulderR: [0.9, 0, -0.35],
      elbowL: [1.2, 0, 0],
      elbowR: [1.2, 0, 0],
    },
  };
}

/** Hand drums (congas): hands alternate on the eighths. */
function playPerc(t: number, p: PoseParams): Pose {
  const beat = beatOf(t, p);
  const base = bandStand(t, p, beat, 0.12);
  const r = stickLift(beat * 2);
  const l = stickLift(beat * 2 + 0.5);
  return {
    pelvisY: base.pelvisY,
    rot: {
      ...base.rot,
      spine: [-0.18, 0, 0],
      shoulderR: [0.45 + 0.3 * r, 0, 0.3],
      elbowR: [0.6 + 0.6 * r, 0, 0],
      shoulderL: [0.45 + 0.3 * l, 0, -0.3],
      elbowL: [0.6 + 0.6 * l, 0, 0],
    },
  };
}

const POSES: Record<PoseName, (t: number, p: PoseParams) => Pose> = {
  idle, sit, strum, talk, walk, dance, sleep,
  play_guitar: playGuitar, play_drums: playDrums, play_keys: playKeys, sing, play_horn: playHorn, play_perc: playPerc,
};

export function evaluatePose(name: PoseName, t: number, params: PoseParams): Pose {
  return POSES[name](t, params);
}

const ACTIVITY_POSE: Record<string, PoseName> = { eat: 'sit', watchStage: 'idle', wander: 'idle' };

/** Activity (or a pose name, e.g. 'walk' or a band pose) → pose. */
export function poseForActivity(activity: string): PoseName {
  if ((POSE_NAMES as readonly string[]).includes(activity)) return activity as PoseName;
  return ACTIVITY_POSE[activity] ?? 'idle';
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
