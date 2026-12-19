import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { evaluatePose, strumAngle, type PoseName } from '../../src/render/figures/poses.ts';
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

describe('instanced figure renderer', async () => {
  const { FigureRenderer } = await import('../../src/render/figures/figureRenderer.ts');
  const look = { height: 1.7, build: 0.4, hair: 'long' as const, tint: '#c9a36b', prop: 'guitar' as const };
  it('draw calls do not grow with the number of figures; only added slots are drawn', () => {
    const r = new FigureRenderer(300);
    const meshes = () => r.group.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    expect(meshes().length).toBe(6);
    for (let i = 0; i < 250; i++) r.add({ id: `f${i}`, look });
    expect(meshes().length).toBe(6);
    expect(meshes().find((m) => m.name === 'figure-limbs')!.count).toBe(250 * 14);
    // Prop meshes only draw slots for figures that have the prop (review M6).
    r.add({ id: 'bare', look: { ...look, hair: 'none', prop: 'none' } });
    expect(meshes().find((m) => m.name === 'figure-guitars')!.count).toBe(250);
    expect(meshes().find((m) => m.name === 'figure-hair')!.count).toBe(250);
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
