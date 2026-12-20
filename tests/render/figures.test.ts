import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { evaluatePose, GAIT_CYCLE_HEIGHTS, POSE_NAMES, poseForActivity, strumAngle, type PoseName } from '../../src/render/figures/poses.ts';
import { proportions, Rig } from '../../src/render/figures/skeleton.ts';

const p = proportions(1.75, 0.4);
const rig = new Rig();
const v = new THREE.Vector3();
const y = (name: Parameters<Rig['position']>[0]) => rig.position(name, v).y;
const pose = (name: PoseName, t: number, seed = 'a', beat?: number) => evaluatePose(name, t, { seed, proportions: p, beat });

describe('rig and poses (plan §4.1)', () => {
  it('standing idle: about as tall as the figure, feet on the ground', () => {
    rig.solve(p, pose('idle', 0));
    const top = y('head') + p.headR * 2;
    expect(top).toBeGreaterThan(1.75 * 0.93);
    expect(top).toBeLessThan(1.75 * 1.03);
    for (const f of ['footL', 'footR'] as const) {
      expect(y(f)).toBeGreaterThanOrEqual(-0.01);
      expect(y(f)).toBeLessThan(0.06);
    }
  });

  it.each(['sit', 'strum', 'talk'] as const)('%s: seated, nothing below the ground, head well below standing height', (name) => {
    for (let t = 0; t < 10; t += 0.37) {
      rig.solve(p, pose(name, t));
      for (const j of ['footL', 'footR', 'kneeL', 'kneeR', 'handL', 'handR', 'toeL', 'toeR'] as const) expect(y(j)).toBeGreaterThan(-0.03);
      expect(y('head')).toBeLessThan(1.0);
      expect(y('head')).toBeGreaterThan(0.6);
    }
  });

  it('strum: on the beat the hand is mid-stroke moving down (down-strum sounds on the beat), one stroke per beat', () => {
    const handY = (beat: number) => {
      rig.solve(p, pose('strum', 0, 'a', beat));
      return y('handR');
    };
    const eps = 0.02;
    for (const b of [3, 4, 7]) {
      expect(handY(b - eps)).toBeGreaterThan(handY(b));
      expect(handY(b)).toBeGreaterThan(handY(b + eps));
      // Up-strum through the strings on the "and".
      expect(handY(b + 0.5 - eps)).toBeLessThan(handY(b + 0.5 + eps));
    }
    const top = handY(3.75), bottom = handY(3.25);
    expect(top - bottom).toBeGreaterThan(0.05);
    expect(handY(3)).toBeCloseTo((top + bottom) / 2, 1);
    expect(strumAngle(3)).toBeCloseTo(0);
    expect(handY(3.1)).toBeCloseTo(handY(4.1), 6);
  });

  it('talk: different talkers gesture at different times, and arms rest between gestures', () => {
    const series = (seed: string) => {
      const out: number[] = [];
      for (let t = 0; t < 60; t += 0.1) {
        rig.solve(p, pose('talk', t, seed));
        out.push(y('handR'));
      }
      return out;
    };
    const a = series('marlow'), b = series('juniper');
    const mean = (s: number[]) => s.reduce((x, y) => x + y, 0) / s.length;
    const ma = mean(a), mb = mean(b);
    let cov = 0, va = 0, vb = 0;
    for (let i = 0; i < a.length; i++) { cov += (a[i]! - ma) * (b[i]! - mb); va += (a[i]! - ma) ** 2; vb += (b[i]! - mb) ** 2; }
    expect(Math.abs(cov / Math.sqrt(va * vb))).toBeLessThan(0.5);
    const rest = Math.min(...a);
    expect(a.filter((h) => h < rest + 0.02).length).toBeGreaterThan(a.length * 0.15);
    expect(Math.max(...a) - rest).toBeGreaterThan(0.15);
  });
});

describe('M6 poses', () => {
  const ALL_POINTS = ['pelvis', 'neck', 'head', 'handL', 'handR', 'elbowL', 'elbowR', 'kneeL', 'kneeR', 'footL', 'footR', 'toeL', 'toeR'] as const;
  const posed = (name: PoseName, t: number, extra: { beat?: number; walked?: number } = {}) => evaluatePose(name, t, { seed: 'b', proportions: p, ...extra });

  it.each(POSE_NAMES)('%s: no joint goes below the ground', (name) => {
    for (let t = 0; t < 12; t += 0.23) {
      rig.solve(p, posed(name, t, { beat: t * 1.7, walked: t * 1.4 }));
      for (const j of ALL_POINTS) expect(y(j), `${name} ${j} at t=${t.toFixed(2)}`).toBeGreaterThan(-0.03);
    }
  });

  it('walk: each foot stays put on the ground during its stance (phase comes from distance walked)', () => {
    const cycle = GAIT_CYCLE_HEIGHTS * p.height;
    // Left stance is the first half of the cycle, right stance the second.
    for (const [foot, from] of [['footL', 0], ['footR', cycle / 2]] as const) {
      const zs: number[] = [];
      for (let i = 0; i <= 20; i++) {
        const walked = from + (i / 20) * (cycle / 2) * 0.98;
        rig.solve(p, posed('walk', 0, { walked }));
        expect(y(foot)).toBeLessThan(0.06);
        // The figure walks towards −Z: world z = local z − walked.
        zs.push(rig.position(foot, v).z - walked);
      }
      // Without phase locking it would slide by the half-cycle walked (~0.74 m).
      expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(0.04);
    }
  });

  it('walk: legs swing in opposition and the cycle repeats every GAIT_CYCLE_HEIGHTS × height', () => {
    const cycle = GAIT_CYCLE_HEIGHTS * p.height;
    rig.solve(p, posed('walk', 0, { walked: cycle / 4 }));
    const zL = rig.position('footL', v).z, zR = rig.position('footR', v).z;
    expect(zL).toBeLessThan(zR - 0.3); // left foot forward (−Z)
    rig.solve(p, posed('walk', 0, { walked: cycle / 4 + cycle }));
    expect(rig.position('footL', v).z).toBeCloseTo(zL, 6);
  });

  it('sleep: lying flat', () => {
    for (let t = 0; t < 10; t += 0.5) {
      rig.solve(p, posed('sleep', t));
      for (const j of ALL_POINTS) expect(y(j)).toBeLessThan(0.35);
    }
    rig.solve(p, posed('sleep', 0));
    expect(Math.abs(rig.position('head', v).z - rig.position('footL', v).z)).toBeGreaterThan(1.2);
  });

  it('dance: the knees bend on the beat (pelvis lowest on the beat)', () => {
    const py = (beat: number) => posed('dance', 0, { beat }).pelvisY;
    for (const b of [4, 5]) {
      expect(py(b)).toBeLessThan(py(b + 0.5));
    }
  });

  it('drums: right stick hits every eighth, left stick on beats 2 and 4', () => {
    const hand = (j: 'handL' | 'handR', beat: number) => {
      rig.solve(p, posed('play_drums', 0, { beat }));
      return y(j);
    };
    for (const b of [8, 8.5, 9, 9.5]) expect(hand('handR', b)).toBeLessThan(hand('handR', b + 0.25) - 0.03);
    expect(hand('handL', 9)).toBeLessThan(hand('handL', 8) - 0.05); // beat index 9 = "2" of the bar
  });

  it('activities map to poses', () => {
    expect(poseForActivity('dance')).toBe('dance');
    expect(poseForActivity('sleep')).toBe('sleep');
    expect(poseForActivity('walk')).toBe('walk');
    expect(poseForActivity('watchStage')).toBe('idle');
    expect(poseForActivity('eat')).toBe('sit');
    expect(poseForActivity('play_drums')).toBe('play_drums');
    expect(poseForActivity('nonsense')).toBe('idle');
  });
});

describe('instanced figure renderer', async () => {
  const { FigureRenderer } = await import('../../src/render/figures/figureRenderer.ts');
  const look = { height: 1.7, build: 0.4, hair: 'long' as const, tint: '#c9a36b', prop: 'guitar' as const };
  it('draw calls do not grow with the number of figures; only added slots are drawn', () => {
    const r = new FigureRenderer(300);
    const meshes = () => r.group.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    const n = meshes().length;
    expect(n).toBe(11); // limbs, heads, hair + 8 prop meshes
    for (let i = 0; i < 250; i++) r.add({ id: `f${i}`, look });
    for (const prop of ['drums', 'keys', 'mic', 'horn', 'conga', 'bass'] as const) r.add({ id: prop, look: { ...look, prop } });
    expect(meshes().length).toBe(n);
    expect(meshes().find((m) => m.name === 'figure-limbs')!.count).toBe(256 * 14);
    expect(meshes().find((m) => m.name === 'figure-drums')!.count).toBe(1);
    // Prop meshes only draw slots for figures that have the prop (review M6).
    r.add({ id: 'bare', look: { ...look, hair: 'none', prop: 'none' } });
    expect(meshes().find((m) => m.name === 'figure-guitars')!.count).toBe(251); // 250 guitars + 1 bass
    expect(meshes().find((m) => m.name === 'figure-hair')!.count).toBe(256);
    expect(meshes().find((m) => m.name === 'figure-hats')!.count).toBe(0);
  });
  it('places a present figure at its position and hides an absent one', () => {
    const r = new FigureRenderer(2);
    r.add({ id: 'a', look });
    r.add({ id: 'b', look });
    const states = [
      { present: true, x: 10, y: 2, z: -5, yaw: 0, activity: 'strum' },
      { present: false, x: 0, y: 0, z: 0, yaw: 0, activity: 'none' },
    ];
    r.update(1, (i) => states[i]!, new THREE.Vector3());
    const heads = r.group.getObjectByName('figure-heads') as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    heads.getMatrixAt(0, m);
    pos.setFromMatrixPosition(m);
    expect(pos.x).toBeCloseTo(10, 0);
    expect(pos.z).toBeCloseTo(-5, 0);
    expect(pos.y).toBeGreaterThan(2.5);
    heads.getMatrixAt(1, m);
    expect(m.determinant()).toBe(0);
  });
});

describe('sing: left hand at the mic', () => {
  it.each([1.6, 1.75, 1.9])('height %s: the hand is within 12 cm of the mic at mouth level', (h) => {
    const pp = proportions(h, 0.3);
    const r = new Rig();
    const hand = new THREE.Vector3();
    const head = new THREE.Vector3();
    for (let t = 0; t < 6; t += 0.5) {
      r.solve(pp, evaluatePose('sing', t, { seed: 's', proportions: pp, beat: t * 2 }));
      r.position('handL', hand);
      r.position('head', head);
      // Mic as figureRenderer places it: at head height + 1 cm, stand 0.38 m out scaled by height.
      expect(hand.distanceTo(new THREE.Vector3(0, head.y + 0.01, -0.38 * (head.y / 1.49) + 0.04))).toBeLessThan(0.12);
    }
  });
});
