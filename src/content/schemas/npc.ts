import { z } from 'zod';
import { Color, FestivalTime, Id, RelPath } from './common.ts';

export const ACTIVITIES = ['wander', 'dance', 'sit', 'sleep', 'watchStage', 'eat', 'strum', 'talk'] as const;

export const ScheduleEntrySchema = z
  .strictObject({
    from: FestivalTime,
    to: FestivalTime,
    activity: z.enum(ACTIVITIES),
    /** A prop id from map.yaml (campfire, tent). */
    place: Id.optional(),
    /** An area id from map.yaml. */
    area: Id.optional(),
  })
  .refine((e) => (e.place === undefined) !== (e.area === undefined), {
    message: 'Give exactly one of place or area',
  });

export const LookSchema = z.strictObject({
  height: z.number().min(1.3).max(2.1),
  build: z.number().min(0).max(1),
  hair: z.enum(['none', 'short', 'long', 'afro']).default('short'),
  tint: Color,
  prop: z.enum(['none', 'guitar', 'hat', 'cup']).default('none'),
});

/** <pack>/npcs/*.yaml */
export const NpcSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  look: LookSchema,
  /** Ink file relative to dialogue/. */
  dialogue: RelPath.optional(),
  /** Tent prop id. */
  home: Id.optional(),
  schedule: z.array(ScheduleEntrySchema).min(1),
  /** Positional audio source attached to this NPC (audio id). */
  audio: Id.optional(),
  /** Strum tempo; must match the attached audio asset's bpm when both are set. */
  bpm: z.number().min(30).max(240).optional(),
  /** Ambient voice audio ids. */
  barks: z.array(Id).default([]),
});
export type Npc = z.infer<typeof NpcSchema>;
export type ScheduleEntry = z.infer<typeof ScheduleEntrySchema>;
