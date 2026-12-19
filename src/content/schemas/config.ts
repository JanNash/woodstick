import { z } from 'zod';
import { FestivalTime } from './common.ts';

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
});
export type Config = z.infer<typeof ConfigSchema>;
