import { z } from 'zod';
import { Color, FestivalTime } from './common.ts';

/** One palette keyframe, keyed by sun elevation (plan §4.2 item 1). */
export const PaletteKeySchema = z.strictObject({
  sun_elevation: z.number().min(-90).max(90),
  sky_zenith: Color,
  sky_horizon: Color,
  sun_color: Color,
  sun_intensity: z.number().min(0),
  ambient_sky: Color,
  ambient_ground: Color,
  ambient_intensity: z.number().min(0),
  fog_color: Color,
  fog_density: z.number().min(0).max(0.1),
  exposure: z.number().positive(),
});
export type PaletteKey = z.infer<typeof PaletteKeySchema>;

/** <pack>/config.yaml: one per game (id "config/main"); mods change it via patches. */
export const ConfigSchema = z.strictObject({
  clock: z.strictObject({
    start: FestivalTime,
    /** Festival seconds per real second. 0 = paused, 1 = real time. */
    scale: z.number().min(0).max(3600),
    max_scale: z.number().min(1).max(3600).default(3600),
  }),
  sim: z.strictObject({
    rate: z.number().int().min(10).max(120).default(30),
    seed: z.union([z.string(), z.number()]).default('woodstick'),
  }),
  player: z.strictObject({
    region: z.string().min(1),
    spawn: z.strictObject({ x: z.number(), z: z.number() }),
    yaw_deg: z.number().default(0),
    walk_speed: z.number().positive().default(1.4),
    sprint_speed: z.number().positive().default(3.5),
    radius: z.number().positive().default(0.3),
    eye_height: z.number().positive().default(1.62),
  }),
  /** Sorted by sun_elevation ascending; everything in the sky/light/fog interpolates from it. */
  palette: z
    .array(PaletteKeySchema)
    .min(2)
    .refine((keys) => keys.every((k, i) => i === 0 || k.sun_elevation > keys[i - 1]!.sun_elevation), 'Keys must be sorted by sun_elevation, ascending, without duplicates'),
  /** Moonlight on the shared directional light when the sun is down. */
  moonlight: z.strictObject({ color: Color, intensity: z.number().min(0) }),
});

export type Config = z.infer<typeof ConfigSchema>;
