import { z } from 'zod';
import { Decibels, Id, RelPath } from './common.ts';

export const AUDIO_CATEGORIES = ['stage', 'music', 'voices', 'ambience', 'ambienceSpot', 'sfx'] as const;
export const LICENSES = ['CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0', 'CC-BY-NC-3.0', 'CC-BY-NC-4.0'] as const;
export const isNc = (license: string): boolean => license.startsWith('CC-BY-NC');
export const needsAttribution = (license: string): boolean => license.startsWith('CC-BY');

export const AudioSourceSchema = z
  .strictObject({
    title: z.string().min(1),
    author: z.string().min(1),
    url: z.url().optional(),
    license: z.enum(LICENSES),
    freesound_id: z.number().int().positive().optional(),
    modified: z.string().optional(),
    /** Synthesised by tools/gen-placeholder-audio.ts (plan §0.6). */
    generated: z.boolean().default(false),
  })
  .refine((s) => !needsAttribution(s.license) || s.url !== undefined, { message: 'CC-BY licences need a url for attribution', path: ['url'] });

export const AudioEntrySchema = z.strictObject({
  id: Id,
  category: z.enum(AUDIO_CATEGORIES),
  files: z
    .strictObject({ opus: RelPath.optional(), aac: RelPath.optional(), wav: RelPath.optional() })
    .refine((f) => f.opus || f.aac || f.wav, 'Give at least one file (opus, aac or wav)'),
  /** Seconds; omit = whole file. */
  loop: z.strictObject({ start: z.number().min(0), end: z.number().positive() }).refine((l) => l.end > l.start, 'end must be after start').optional(),
  bpm: z.number().min(30).max(240).optional(),
  trim_db: Decibels.default(0),
  source: AudioSourceSchema,
});

/** <pack>/audio/audio.yaml */
export const AudioManifestSchema = z.array(AudioEntrySchema);
export type AudioEntry = z.infer<typeof AudioEntrySchema>;
