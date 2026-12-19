import type { AudioEntry, Config, Item, Npc, Quest, Region } from './schemas/index.ts';
import type { Act } from './schemas/lineup.ts';

export interface Origin {
  pack: string;
  file: string;
  /** Field path of the entry inside its file, e.g. ["regions", 0]. */
  path: PropertyKey[];
}

export interface Entry<T = unknown> {
  value: T;
  origin: Origin;
  /** Patches applied to this entry, in order (named in cross-reference errors). */
  patchedBy?: Origin[];
}

export interface PackInfo {
  id: string;
  name: string;
  version: string;
  allowNc: boolean;
  /** Base path or URL of the pack, ending in "/". Asset paths resolve against it. */
  base: string;
}

export interface LineupMeta {
  stage: string;
  changeover_audio: string;
  /** Sign prop next to the stage that shows the act's name (plan M6). */
  sign?: string | undefined;
}

/** Namespaces of content ids ("npc/sunny"). */
export type Namespace = 'config' | 'region' | 'npc' | 'quest' | 'item' | 'act' | 'lineup' | 'name' | 'audio' | 'dialogue';

/**
 * The merged content of all packs. Keyed by namespaced id. The sim gets a plain view of
 * this (no Zod at runtime inside the sim).
 */
export class ContentRegistry {
  readonly packs: PackInfo[] = [];
  readonly entries = new Map<string, Entry>();
  /** Ids removed by a patch → the patch's origin (for cross-reference error messages). */
  readonly removed = new Map<string, Origin>();
  /** Compiled Ink JSON per dialogue file name. */
  readonly compiledDialogue = new Map<string, string>();
  /** Human-readable override log ("example-mod overrides npc/sunny"). */
  readonly overrides: string[] = [];

  get<T>(id: string): Entry<T> | undefined {
    return this.entries.get(id) as Entry<T> | undefined;
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  /** All entries in a namespace, as [shortId, entry]. Insertion (pack) order. */
  list<T>(ns: Namespace): [string, Entry<T>][] {
    const prefix = `${ns}/`;
    const out: [string, Entry<T>][] = [];
    for (const [id, e] of this.entries) if (id.startsWith(prefix)) out.push([id.slice(prefix.length), e as Entry<T>]);
    return out;
  }

  values<T>(ns: Namespace): T[] {
    return this.list<T>(ns).map(([, e]) => e.value);
  }

  get config(): Config | undefined {
    return this.get<Config>('config/main')?.value;
  }
  get npcs(): Npc[] { return this.values<Npc>('npc'); }
  get quests(): Quest[] { return this.values<Quest>('quest'); }
  get items(): Item[] { return this.values<Item>('item'); }
  get regions(): Region[] { return this.values<Region>('region'); }
  get acts(): Act[] { return this.values<Act>('act'); }
  get audio(): AudioEntry[] { return this.values<AudioEntry>('audio'); }
  get lineup(): LineupMeta | undefined { return this.get<LineupMeta>('lineup/main')?.value; }
  actName(actId: string): string | undefined { return this.get<string>(`name/acts.${actId}`)?.value; }

  pack(id: string): PackInfo | undefined {
    return this.packs.find((p) => p.id === id);
  }
}
