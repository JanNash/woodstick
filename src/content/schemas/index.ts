import type { z } from 'zod';
import { AudioManifestSchema } from './audio.ts';
import { ConfigSchema } from './config.ts';
import { LineupFileSchema, NamesFileSchema } from './lineup.ts';
import { MapFileSchema } from './map.ts';
import { NpcSchema } from './npc.ts';
import { ModSchema, PackIndexSchema, type FileKind } from './pack.ts';
import { ItemsFileSchema, QuestSchema } from './quest.ts';

/** File kind → schema of one file of that kind (dialogue is Ink, validated by the compiler). */
export const FILE_SCHEMAS: Record<Exclude<FileKind, 'dialogue'>, z.ZodType> = {
  config: ConfigSchema,
  map: MapFileSchema,
  npcs: NpcSchema,
  quests: QuestSchema,
  items: ItemsFileSchema,
  lineup: LineupFileSchema,
  names: NamesFileSchema,
  audio: AudioManifestSchema,
};

/** Name → schema, for JSON Schema generation (public/mods/_schemas/<name>.json). */
export const JSON_SCHEMAS: Record<string, z.ZodType> = {
  index: PackIndexSchema,
  mod: ModSchema,
  config: ConfigSchema,
  map: MapFileSchema,
  npc: NpcSchema,
  quest: QuestSchema,
  items: ItemsFileSchema,
  lineup: LineupFileSchema,
  names: NamesFileSchema,
  audio: AudioManifestSchema,
};

export * from './audio.ts';
export * from './common.ts';
export * from './conditions.ts';
export * from './config.ts';
export * from './lineup.ts';
export * from './map.ts';
export * from './npc.ts';
export * from './pack.ts';
export * from './quest.ts';
