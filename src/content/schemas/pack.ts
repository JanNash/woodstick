import { z } from 'zod';
import { Id, RelPath } from './common.ts';

/** public/mods/index.json */
export const PackIndexSchema = z.strictObject({
  $schema: z.string().optional(),
  packs: z.array(Id).min(1),
});

export const FILE_KINDS = ['config', 'map', 'npcs', 'dialogue', 'quests', 'items', 'lineup', 'names', 'audio'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const PatchSchema = z.strictObject({
  /** Namespaced id, e.g. "npc/sunny". */
  target: z.string().regex(/^[a-z]+\/[a-z0-9][a-z0-9_.-]*$/, 'Expected a namespaced id like "npc/sunny"'),
  op: z.enum(['merge', 'remove']),
  value: z.record(z.string(), z.unknown()).optional(),
});
export type Patch = z.infer<typeof PatchSchema>;

/** <pack>/mod.yaml */
export const ModSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, 'Expected a version like "0.1.0"'),
  game_version: z.string().min(1),
  depends: z.array(Id).default([]),
  /** Allow CC-BY-NC audio in this pack (hobby builds only, plan §0.1). */
  allow_nc: z.boolean().default(false),
  /** Explicit file lists per kind (static hosts can't glob, and there is no tool for it, plan §0.34). */
  files: z.strictObject(Object.fromEntries(FILE_KINDS.map((k) => [k, z.array(RelPath).optional()])) as Record<FileKind, z.ZodOptional<z.ZodArray<typeof RelPath>>>),
  patches: z.array(PatchSchema).default([]),
});
export type Mod = z.infer<typeof ModSchema>;
