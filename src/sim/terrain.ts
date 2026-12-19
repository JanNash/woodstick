import { makeValueNoise2D } from '../core/noise.ts';
import type { Region } from '../content/schemas/map.ts';

export interface Terrain {
  /** Ground height (metres) at world x/z. */
  heightAt(x: number, z: number): number;
  /** 0..1 mud amount at world x/z (render colour; the sim ignores it). */
  mudAt(x: number, z: number): number;
}

/**
 * Heightmap for one region: a natural bowl (ground rises with distance from the bowl
 * centre beyond flat_radius) plus two octaves of low noise. Pure, shared by sim and render.
 */
export function createTerrain(region: Region): Terrain {
  const t = region.terrain;
  const noise = makeValueNoise2D(t.noise.seed);
  const ox = region.origin.x;
  const oz = region.origin.z;
  const cx = ox + t.bowl.center.x;
  const cz = oz + t.bowl.center.z;
  const flat = t.bowl.flat_radius;
  // Fade noise in over the flat area so the stage stands on level ground.
  const fadeWidth = Math.max(flat, 1);
  return {
    heightAt(x, z) {
      const d = Math.hypot(x - cx, z - cz);
      const rise = Math.max(0, d - flat) * t.bowl.grade;
      const s = t.noise.scale;
      const n = noise(x / s, z / s) + 0.5 * noise((x / s) * 2.7 + 17.3, (z / s) * 2.7 - 5.1);
      const fade = Math.min(1, Math.max(0, (d - flat * 0.5) / fadeWidth));
      return t.base_height + rise + n * t.noise.amplitude * fade;
    },
    mudAt(x, z) {
      let m = 0;
      for (const p of t.mud) {
        const d = Math.hypot(x - (ox + p.at.x), z - (oz + p.at.z));
        m = Math.max(m, 1 - Math.min(1, d / p.radius));
      }
      return m;
    },
  };
}
