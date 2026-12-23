import { describe, expect, it } from 'vitest';
import { LAYOUTS, LFE_CHANNEL, azimuthOf, spreadAt, surroundChannels, vbapGains, type SurroundChannels } from '../../src/audio/spatializers/vbap.ts';
import { usableMode } from '../../src/audio/spatializers/index.ts';

const power = (g: number[]) => g.reduce((s, x) => s + x * x, 0);

describe.each([6, 8] as SurroundChannels[])('panning over %i channels (plan §3.5)', (n) => {
  const layout = LAYOUTS[n];
  it('numbers the channels in order', () => expect(layout.map((s) => s.channel)).toEqual([...Array(n).keys()]));

  it('keeps the total power at every angle and spread, and leaves the subwoofer alone', () => {
    for (let az = -540; az <= 540; az += 7) {
      for (const spread of [0, 0.5, 1]) {
        const g = vbapGains(layout, az, spread);
        expect(power(g)).toBeCloseTo(1, 9);
        expect(g[LFE_CHANNEL]).toBe(0);
      }
    }
  });

  it('plays from one speaker alone when the sound is exactly there', () => {
    for (const s of layout) if (s.azimuth !== null) expect(vbapGains(layout, s.azimuth)[s.channel]).toBeCloseTo(1, 9);
  });

  it('uses at most two speakers, and moves without jumps', () => {
    let last = vbapGains(layout, -180);
    for (let az = -180; az <= 180; az++) {
      const g = vbapGains(layout, az);
      expect(g.filter((x) => x > 1e-9).length).toBeLessThanOrEqual(2);
      g.forEach((x, i) => expect(Math.abs(x - last[i]!)).toBeLessThan(0.06));
      last = g;
    }
  });
});

describe('surround fallback', () => {
  it('uses stereo speakers, not headphones, where surround is missing', () => {
    expect(usableMode('surround', null)).toBe('speakers');
    expect(usableMode('surround', 6)).toBe('surround');
    expect(usableMode('headphones', null)).toBe('headphones');
  });
});

describe('surround directions', () => {
  it('straight behind is even between the rear pair', () => {
    const g = vbapGains(LAYOUTS[6], 180);
    expect(g[4]).toBeCloseTo(Math.SQRT1_2, 9);
    expect(g[5]).toBeCloseTo(Math.SQRT1_2, 9);
  });
  it('azimuth is positive to the right, whichever way the listener looks', () => {
    const at = (fx: number, fz: number, x: number, z: number) => azimuthOf({ pos: { x: 5, y: 0, z: 5 }, fwd: { x: fx, y: 0, z: fz } }, { x: 5 + x, y: 9, z: 5 + z });
    expect(at(0, -1, 0, -3)).toBeCloseTo(0); // north, ahead
    expect(at(0, -1, 3, 0)).toBeCloseTo(90); // north, east is right
    expect(at(1, 0, 0, 3)).toBeCloseTo(90); // east, south is right
    expect(at(0, 1, 3, 0)).toBeCloseTo(-90); // south, east is left
  });
  it('spreads only close by', () => {
    expect(spreadAt(0)).toBe(1);
    expect(spreadAt(1)).toBe(0);
    expect(spreadAt(30)).toBe(0);
  });
  it('is only offered from six channels on (plan M10)', () => {
    expect([2, 4, 6, 7, 8, 32].map(surroundChannels)).toEqual([null, null, 6, 6, 8, 8]);
  });
});
