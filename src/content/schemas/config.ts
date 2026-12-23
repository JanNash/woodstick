import { z } from 'zod';
import { Color, FestivalTime, Id } from './common.ts';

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
  /** Colour grade after tone mapping (plan §4.2 item 9, M7): multiply tint, saturation, contrast. */
  grade_tint: Color.default('#ffffff'),
  saturation: z.number().min(0).max(2).default(1),
  contrast: z.number().min(0.5).max(1.5).default(1),
});
export type PaletteKey = z.infer<typeof PaletteKeySchema>;

export const AtmosphereSchema = z.strictObject({
  /** Bloom picks up only what is brighter than `threshold` (fires, stage, sun) after exposure. */
  bloom: z.strictObject({ threshold: z.number().min(0).default(0.85), intensity: z.number().min(0).default(1.2), smoothing: z.number().min(0).max(1).default(0.25) }).default({ threshold: 0.85, intensity: 1.2, smoothing: 0.25 }),
  vignette: z.number().min(0).max(1).default(0.45),
  grain: z.number().min(0).max(0.5).default(0.05),
  /** Height fog: denser below `base_height` (m), thinning upwards by `height_falloff` per metre; sun_tint 0..1. */
  fog: z.strictObject({ base_height: z.number().default(0), height_falloff: z.number().min(0).default(0.03), sun_tint: z.number().min(0).max(1).default(0.7) }).default({ base_height: 0, height_falloff: 0.03, sun_tint: 0.7 }),
  /** Sun/moon shadow map: texels and the side of the square it covers around the player (m). */
  /** softness: PCF filter radius in shadow-map texels (same sample count at any value). */
  shadows: z.strictObject({ size: z.number().int().min(256).max(4096).default(2048), extent: z.number().positive().default(60), softness: z.number().min(0).max(8).default(3) }).default({ size: 2048, extent: 60, softness: 3 }),
  stars: z.number().int().min(0).max(10000).default(1800),
});
export type Atmosphere = z.infer<typeof AtmosphereSchema>;

/** Distance/air/reverb curve for one audio category (plan §3.3; see audio/distance.ts). */
export const CategoryCurveSchema = z
  .strictObject({
    ref: z.number().positive(),
    rolloff: z.number().min(0),
    max_distance: z.number().positive(),
    min_gain_db: z.number().max(0).optional(),
    air_scale: z.number().positive().optional(),
    min_cutoff: z.number().min(20).max(20000).optional(),
    reverb_send: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
    /** Sound travels at 343 m/s: delay by distance (gives Doppler when either side moves). */
    propagation: z.boolean().default(true),
  })
  .refine((c) => c.max_distance > c.ref, { message: 'max_distance must be greater than ref', path: ['max_distance'] });
export type CategoryCurveConfig = z.infer<typeof CategoryCurveSchema>;

export const AudioConfigSchema = z.strictObject({
  master_db: z.number().max(6).default(0),
  /** At most this many positional voices play at once (§3.7). */
  max_voices: z.number().int().min(1).max(64).default(24),
  /** Soft limiter on the master bus (§3.2). */
  limiter: z.strictObject({ threshold_db: z.number().max(0), ratio: z.number().min(1).max(20) }),
  /** Procedural open-air impulse response (§3.4). */
  reverb: z.strictObject({
    decay: z.number().positive().max(6),
    early_ms: z.array(z.number().positive().max(500)).max(8),
    seed: z.union([z.string(), z.number()]),
  }),
  /** Attention focus (plan §0.14): facing a nearby foreground sound ducks other prominent ones. */
  attention: z
    .strictObject({
      holders: z.array(z.enum(['stage', 'music', 'voices', 'ambienceSpot', 'sfx'])).min(1),
      near: z.number().min(0),
      range: z.number().positive(),
      angle_full_deg: z.number().min(0).max(180),
      angle_zero_deg: z.number().min(0).max(180),
      tau: z.number().min(0).max(5),
      strength: z.number().min(0).max(3).default(1),
      duck: z.partialRecord(z.enum(['stage', 'music', 'voices', 'ambienceSpot', 'sfx']), z.strictObject({ db: z.number().max(0).min(-40), lpf: z.number().min(200).max(20000).optional() })),
    })
    .refine((a) => a.range > a.near, { message: 'range must be greater than near', path: ['range'] })
    .refine((a) => a.angle_zero_deg > a.angle_full_deg, { message: 'angle_zero_deg must be greater than angle_full_deg', path: ['angle_zero_deg'] }),
  /** Conversation focus (plan §3.6): what drops while a dialogue is open. */
  conversation: z
    .strictObject({
      tau_open: z.number().min(0).max(5).default(0.15),
      tau_close: z.number().min(0).max(5).default(0.4),
      duck: z.partialRecord(z.enum(['stage', 'music', 'voices', 'ambienceSpot', 'sfx']), z.strictObject({ db: z.number().max(0).min(-40), lpf: z.number().min(200).max(20000).optional() })),
      ambience_db: z.number().max(0).min(-40).default(-3),
    })
    .default({ tau_open: 0.15, tau_close: 0.4, duck: { stage: { db: -8, lpf: 3500 }, music: { db: -6 }, voices: { db: -6 } }, ambience_db: -3 }),
  /** Stereo ambience per time of day, crossfaded (plan §3.8). Leave one out for silence. */
  beds: z.strictObject({ gain_db: z.number().max(6).default(-12), dawn: Id.optional(), day: Id.optional(), dusk: Id.optional(), night: Id.optional() }).default({ gain_db: -12 }),
  /** Master duck while paused (plan §0.10). */
  pause_duck_db: z.number().max(0).default(-12),
  categories: z.strictObject({
    stage: CategoryCurveSchema,
    music: CategoryCurveSchema,
    voices: CategoryCurveSchema,
    ambienceSpot: CategoryCurveSchema,
    sfx: CategoryCurveSchema,
  }),
});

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
  /** Atmosphere constants (plan M7, §4.2); the per-time-of-day values are in the palette. */
  atmosphere: AtmosphereSchema.default(AtmosphereSchema.parse({})),
  audio: AudioConfigSchema,
});

export type Config = z.infer<typeof ConfigSchema>;
