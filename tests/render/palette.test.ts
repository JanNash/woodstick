import { describe, expect, it } from 'vitest';
import { samplePalette } from '../../src/render/palette.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

describe('palette', () => {
  it('base palette is continuous over the whole elevation range (no pops)', async () => {
    const { registry } = await loadContentFromDisk();
    const keys = registry.config!.palette;
    let prev = samplePalette(keys, -90);
    for (let e = -89.9; e <= 90; e += 0.1) {
      const s = samplePalette(keys, e);
      const d = Math.max(
        ...s.skyZenith.map((v, i) => Math.abs(v - prev.skyZenith[i]!)),
        ...s.skyHorizon.map((v, i) => Math.abs(v - prev.skyHorizon[i]!)),
        ...s.fogColor.map((v, i) => Math.abs(v - prev.fogColor[i]!)),
        Math.abs(s.sunIntensity - prev.sunIntensity) / 3,
      );
      expect(d).toBeLessThan(0.02);
      prev = s;
    }
  });

  it('hits key values exactly at key elevations and clamps outside', async () => {
    const { registry } = await loadContentFromDisk();
    const keys = registry.config!.palette;
    expect(samplePalette(keys, keys[2]!.sun_elevation).sunIntensity).toBe(keys[2]!.sun_intensity);
    expect(samplePalette(keys, -90).fogDensity).toBe(keys[0]!.fog_density);
    expect(samplePalette(keys, 90).exposure).toBe(keys[keys.length - 1]!.exposure);
  });
});

describe('colour grade (M7)', () => {
  it('is warm at sunset, cool and desaturated at night, neutral at noon', async () => {
    const { registry } = await loadContentFromDisk();
    const keys = registry.config!.palette;
    const night = samplePalette(keys, -20);
    const dusk = samplePalette(keys, 0);
    const noon = samplePalette(keys, 60);
    expect(dusk.gradeTint[0]).toBeGreaterThan(dusk.gradeTint[2]); // warm
    expect(night.gradeTint[2]).toBeGreaterThan(night.gradeTint[0]); // cool
    expect(night.saturation).toBeLessThan(noon.saturation);
    expect(noon.gradeTint).toEqual([1, 1, 1]);
  });

  it('defaults to a neutral grade when a palette key leaves it out', async () => {
    const { PaletteKeySchema } = await import('../../src/content/schemas/config.ts');
    const { registry } = await loadContentFromDisk();
    const k = registry.config!.palette[0]!;
    const bare = PaletteKeySchema.parse({ ...k, grade_tint: undefined, saturation: undefined, contrast: undefined });
    const s = samplePalette([bare, { ...bare, sun_elevation: 10 }], 5);
    expect(s.gradeTint).toEqual([1, 1, 1]);
    expect(s.saturation).toBe(1);
    expect(s.contrast).toBe(1);
  });
});
