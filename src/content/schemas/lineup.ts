import { z } from 'zod';
import { FestivalTime, Id } from './common.ts';

export const INSTRUMENTS = ['guitar', 'bass', 'drums', 'keys', 'organ', 'vocals', 'horns', 'percussion'] as const;

export const ActSchema = z.strictObject({
  /** Also the key into names.yaml `acts`. */
  id: Id,
  from: FestivalTime,
  to: FestivalTime,
  /** Stage audio id (category stage). */
  audio: Id,
  bpm: z.number().min(40).max(240),
  band: z.array(z.strictObject({ instrument: z.enum(INSTRUMENTS) })).min(1).max(12),
});

/** <pack>/lineup.yaml */
export const LineupFileSchema = z.strictObject({
  /** Stage prop id from map.yaml. */
  stage: Id,
  /** Audio id played between acts (tuning, mic checks). */
  changeover_audio: Id,
  /** Sign prop (kind sign) that shows the current act's name. */
  sign: Id.optional(),
  acts: z.array(ActSchema).min(1),
});
export type Act = z.infer<typeof ActSchema>;

/** <pack>/names.yaml: the single place for parody names. */
export const NamesFileSchema = z.strictObject({
  acts: z.record(Id, z.string().min(1)),
});
