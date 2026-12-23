import { z } from 'zod';
import { Color, Id, XZ } from './common.ts';

/** Collision/visual footprint. Boxes are axis-aligned in the prop's local frame (rotated by rot_deg). */
export const ShapeSchema = z.union([
  z.strictObject({ box: z.strictObject({ w: z.number().positive(), d: z.number().positive(), h: z.number().positive() }) }),
  z.strictObject({ circle: z.strictObject({ r: z.number().positive(), h: z.number().positive() }) }),
]);

export const PROP_KINDS = ['tent', 'stage', 'speaker_tower', 'campfire', 'sign', 'log', 'rock', 'tree', 'fence', 'platform'] as const;

export const PropSchema = z.strictObject({
  id: Id,
  kind: z.enum(PROP_KINDS),
  /** Position relative to the region origin, metres. */
  at: XZ,
  rot_deg: z.number().default(0),
  shape: ShapeSchema,
  /** false = walk-through (e.g. a sign's thin post). */
  solid: z.boolean().default(true),
  color: Color.optional(),
});

export const AreaSchema = z.strictObject({
  id: Id,
  center: XZ,
  radius: z.number().positive(),
});

export const TerrainSchema = z.strictObject({
  base_height: z.number().default(0),
  /** Natural bowl: ground rises with distance from `center` beyond `flat_radius`. */
  bowl: z.strictObject({ center: XZ, flat_radius: z.number().min(0), grade: z.number() }),
  noise: z.strictObject({ amplitude: z.number().min(0), scale: z.number().positive(), seed: z.union([z.string(), z.number()]) }),
  mud: z.array(z.strictObject({ at: XZ, radius: z.number().positive() })).default([]),
  /** Grid resolution of the render mesh (metres per cell). */
  cell: z.number().positive().default(2),
});

/** A static positional sound emitter (plan M4): at a prop or a point. */
export const SoundSchema = z
  .strictObject({
    id: Id,
    /** A fixed audio id; or use `feed`. */
    audio: Id.optional(),
    /** `stage`: plays whatever the lineup puts on the stage (the act's loop, or the changeover loop), crossfading on changes (plan M6). */
    feed: z.literal('stage').optional(),
    /** Only sound while the stage is in this phase (e.g. crowd murmur between sets); fades over 3 s. */
    during: z.enum(['act', 'changeover']).optional(),
    /** Only sound while NPCs sit at the emitter's prop (e.g. a group's chatter); fades over 2 s. */
    when_occupied: z.boolean().default(false),
    /** Only sound at these times of day (e.g. crickets at night); fades with the light. */
    phases: z.array(z.enum(['dawn', 'day', 'dusk', 'night'])).min(1).optional(),
    prop: Id.optional(),
    at: XZ.optional(),
    /** Height above the ground, metres. */
    height: z.number().min(0).default(1.2),
    gain_db: z.number().max(12).default(0),
    /** Play one channel of a stereo file (0 = left, 1 = right); positional sources are mono. */
    channel: z.union([z.literal(0), z.literal(1)]).optional(),
    /**
     * Emitters with the same sync group play in step (e.g. the two PA towers of one mix).
     * Without one, each emitter gets its own loop phase, so copies don't play in unison.
     */
    sync: Id.optional(),
  })
  .refine((s) => (s.prop === undefined) !== (s.at === undefined), 'Give exactly one of prop or at')
  .refine((s) => (s.audio === undefined) !== (s.feed === undefined), 'Give exactly one of audio or feed')
  .refine((s) => !s.when_occupied || s.prop !== undefined, { message: 'when_occupied needs a prop', path: ['when_occupied'] });
export type Sound = z.infer<typeof SoundSchema>;

/**
 * A region of the world (plan M2): one per map file entry. The MVP has one,
 * "festival_hill"; the walk-in from White Lake adds more.
 */
export const RegionSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  /** Region origin in world metres. */
  origin: XZ,
  /** Walkable bounds relative to the origin. */
  bounds: z.strictObject({ min_x: z.number(), max_x: z.number(), min_z: z.number(), max_z: z.number() })
    .refine((b) => b.min_x < b.max_x && b.min_z < b.max_z, 'min must be less than max'),
  terrain: TerrainSchema,
  props: z.array(PropSchema).default([]),
  areas: z.array(AreaSchema).default([]),
  sounds: z.array(SoundSchema).default([]),
  /**
   * Follow spots on the stage (M7): which props they hang on and how high (m). At most 4,
   * the size of the renderer's fixed spot-light pool.
   */
  stage_lights: z.array(z.strictObject({ prop: Id, height: z.number().positive() })).max(4).default([]),
});

/** <pack>/map.yaml */
export const MapFileSchema = z.strictObject({ regions: z.array(RegionSchema).min(1) });
export type Region = z.infer<typeof RegionSchema>;
export type Prop = z.infer<typeof PropSchema>;
export type Area = z.infer<typeof AreaSchema>;
