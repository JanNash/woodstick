import type { PaletteKey } from '../content/schemas/config.ts';

/** RGB in 0..1 (sRGB-encoded, as authored). */
export type Rgb = [number, number, number];

export interface PaletteSample {
  skyZenith: Rgb;
  skyHorizon: Rgb;
  sunColor: Rgb;
  sunIntensity: number;
  ambientSky: Rgb;
  ambientGround: Rgb;
  ambientIntensity: number;
  fogColor: Rgb;
  fogDensity: number;
  exposure: number;
  gradeTint: Rgb;
  saturation: number;
  contrast: number;
}

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const num = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Interpolate the palette at a sun elevation (degrees). Clamped at both ends. Smooth
 * (smoothstep within each segment) so sky, fog and light never pop.
 */
export function samplePalette(keys: readonly PaletteKey[], elevation: number): PaletteSample {
  const first = keys[0]!;
  const last = keys[keys.length - 1]!;
  let a = first;
  let b = first;
  let t = 0;
  if (elevation <= first.sun_elevation) a = b = first;
  else if (elevation >= last.sun_elevation) a = b = last;
  else {
    for (let i = 1; i < keys.length; i++) {
      const k = keys[i]!;
      if (elevation <= k.sun_elevation) {
        a = keys[i - 1]!;
        b = k;
        const u = (elevation - a.sun_elevation) / (b.sun_elevation - a.sun_elevation);
        t = u * u * (3 - 2 * u);
        break;
      }
    }
  }
  return {
    skyZenith: mix(hexToRgb(a.sky_zenith), hexToRgb(b.sky_zenith), t),
    skyHorizon: mix(hexToRgb(a.sky_horizon), hexToRgb(b.sky_horizon), t),
    sunColor: mix(hexToRgb(a.sun_color), hexToRgb(b.sun_color), t),
    sunIntensity: num(a.sun_intensity, b.sun_intensity, t),
    ambientSky: mix(hexToRgb(a.ambient_sky), hexToRgb(b.ambient_sky), t),
    ambientGround: mix(hexToRgb(a.ambient_ground), hexToRgb(b.ambient_ground), t),
    ambientIntensity: num(a.ambient_intensity, b.ambient_intensity, t),
    fogColor: mix(hexToRgb(a.fog_color), hexToRgb(b.fog_color), t),
    fogDensity: num(a.fog_density, b.fog_density, t),
    exposure: num(a.exposure, b.exposure, t),
    gradeTint: mix(hexToRgb(a.grade_tint), hexToRgb(b.grade_tint), t),
    saturation: num(a.saturation, b.saturation, t),
    contrast: num(a.contrast, b.contrast, t),
  };
}
