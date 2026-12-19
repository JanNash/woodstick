import { describe, expect, it } from 'vitest';
import { layoutBand, type Deck, type Instrument } from '../../src/render/stage/band.ts';

const deck: Deck = { x: 0, y: 2.6, z: -14, w: 24, d: 14, rot: 0 };
const jopler: Instrument[] = ['vocals', 'guitar', 'keys', 'bass', 'drums', 'horns', 'horns', 'horns'];

describe('band layout (plan M6)', () => {
  it('one figure per instrument, in line-up order, all on the deck facing the crowd (+Z)', () => {
    const band = layoutBand('jopler', jopler, deck);
    expect(band.map((b) => b.instrument)).toEqual(jopler);
    for (const b of band) {
      expect(Math.abs(b.x - deck.x)).toBeLessThan(deck.w / 2 - 0.5);
      expect(Math.abs(b.z - deck.z)).toBeLessThan(deck.d / 2 - 0.5);
      expect(b.y).toBe(deck.y);
      // forward = (−sin yaw, −cos yaw) points to +Z
      expect(-Math.cos(b.yaw)).toBeCloseTo(1);
    }
  });
  it('drums and keys stand behind the front line; the singer is front and centre', () => {
    const band = layoutBand('jopler', jopler, deck);
    const z = (i: Instrument) => band.find((b) => b.instrument === i)!.z;
    expect(z('drums')).toBeLessThan(z('guitar') - 3);
    expect(z('keys')).toBeLessThan(z('guitar') - 3);
    const singer = band.find((b) => b.instrument === 'vocals')!;
    const front = band.filter((b) => b.z === singer.z).map((b) => b.x);
    expect(Math.abs(singer.x - (Math.min(...front) + Math.max(...front)) / 2)).toBeLessThan(1.1);
  });
  it('nobody stands closer than 1.5 m to anyone else, even with a big band', () => {
    const big: Instrument[] = ['vocals', 'vocals', 'guitar', 'guitar', 'bass', 'drums', 'drums', 'keys', 'organ', 'horns', 'horns', 'percussion'];
    const band = layoutBand('x', big, deck);
    for (let i = 0; i < band.length; i++) for (let j = i + 1; j < band.length; j++) {
      expect(Math.hypot(band[i]!.x - band[j]!.x, band[i]!.z - band[j]!.z)).toBeGreaterThan(1.5);
    }
  });
  it('instruments pick poses and props; looks are deterministic per act', () => {
    const band = layoutBand('whom', ['vocals', 'guitar', 'bass', 'drums'], deck);
    expect(band.map((b) => [b.pose, b.look.prop])).toEqual([['sing', 'mic'], ['play_guitar', 'guitar'], ['play_guitar', 'bass'], ['play_drums', 'drums']]);
    expect(layoutBand('whom', ['vocals'], deck)[0]!.look).toEqual(band[0]!.look);
    expect(layoutBand('heap', ['vocals'], deck)[0]!.look).not.toEqual(band[0]!.look);
  });
  it('a rotated stage rotates the layout', () => {
    const band = layoutBand('whom', ['vocals', 'drums'], { ...deck, rot: Math.PI / 2 });
    const singer = band[0]!, drums = band[1]!;
    // Front now faces +X: the singer is further towards +X than the drummer.
    expect(singer.x).toBeGreaterThan(drums.x + 3);
  });
});
