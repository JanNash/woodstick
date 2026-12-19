import { z } from 'zod';
import { checkCrossReferences } from './crossref.ts';
import { FileNotFound, type ContentError } from './errors.ts';
import { compileInk } from './inkCompiler.ts';
import { deepMerge, isPlainObject } from './merge.ts';
import { ContentRegistry, type Origin, type PackInfo } from './registry.ts';
import {
  ActSchema,
  AudioEntrySchema,
  ConfigSchema,
  FILE_KINDS,
  ItemSchema,
  ModSchema,
  NpcSchema,
  PackIndexSchema,
  QuestSchema,
  RegionSchema,
  type FileKind,
  type Mod,
} from './schemas/index.ts';
import { Id } from './schemas/common.ts';
import { satisfies } from './semver.ts';
import { parseYaml } from './yamlFile.ts';
import { validate } from './zodErrors.ts';

export const GAME_VERSION = '0.1.0';

export interface LoadOptions {
  /** Reads a text file by path/URL; rejects (or throws) if it doesn't exist. */
  fetchText: (path: string) => Promise<string>;
  /** Root of the mods folder, ending in "/" (browser: "mods/", Node: an absolute path). */
  modsRoot: string;
  /** Extra pack base URLs (each ending in "/"), loaded after index.json (`?mods=`). */
  extraPacks?: string[];
  /** Optional asset existence check (validate CLI). Receives a full path. */
  fileExists?: (path: string) => Promise<boolean>;
  /** Treat CC-BY-NC audio as an error even where allowed (`--commercial`). */
  commercial?: boolean;
}

export interface LoadResult {
  registry: ContentRegistry;
  errors: ContentError[];
}

const LineupMetaSchema = z.strictObject({ stage: Id, changeover_audio: Id, sign: Id.optional() });

/** Schema of one entry per namespace (used for list files and to re-validate patched entries). */
const ENTRY_SCHEMAS: Record<string, z.ZodType> = {
  config: ConfigSchema,
  region: RegionSchema,
  npc: NpcSchema,
  quest: QuestSchema,
  item: ItemSchema,
  act: ActSchema,
  lineup: LineupMetaSchema,
  name: z.string().min(1),
  audio: AudioEntrySchema,
};

interface RawEntry {
  id: string;
  value: unknown;
  path: PropertyKey[];
}

/** Load, validate and merge every pack. Never throws for content problems: they are returned as errors. */
export async function loadContent(opts: LoadOptions): Promise<LoadResult> {
  const registry = new ContentRegistry();
  const errors: ContentError[] = [];
  const fail = (e: ContentError) => errors.push(e);

  // 1. Pack list.
  const bases: { expectedId?: string; base: string }[] = [];
  const index = await tryFetch(opts.fetchText, `${opts.modsRoot}index.json`);
  if (!index.ok) {
    fail({ pack: 'mods', file: 'index.json', message: index.message });
  } else {
    let json: unknown;
    try {
      json = JSON.parse(index.text);
    } catch (e) {
      fail({ pack: 'mods', file: 'index.json', message: `JSON: ${(e as Error).message}` });
    }
    if (json !== undefined) {
      const r = validate(PackIndexSchema, json, 'mods', 'index.json');
      if (!r.ok) errors.push(...r.errors);
      else {
        if (r.value.packs[0] !== 'base') fail({ pack: 'mods', file: 'index.json', path: 'packs.0', message: 'The base pack must be first' });
        for (const id of r.value.packs) bases.push({ expectedId: id, base: `${opts.modsRoot}${id}/` });
      }
    }
  }
  for (const url of opts.extraPacks ?? []) bases.push({ base: url.endsWith('/') ? url : `${url}/` });

  // 2–4. Each pack: manifest, files, merge.
  for (const { expectedId, base } of bases) {
    await loadPack(registry, errors, opts, base, expectedId);
  }

  // 5. Cross-references on the merged registry.
  errors.push(...(await checkCrossReferences(registry, opts)));

  // 6. Compile Ink.
  for (const [file, entry] of registry.list<string>('dialogue')) {
    const r = compileInk(entry.value, entry.origin.pack, entry.origin.file);
    if (r.json) registry.compiledDialogue.set(file, r.json);
    errors.push(...r.errors);
  }

  return { registry, errors };
}

async function loadPack(registry: ContentRegistry, errors: ContentError[], opts: LoadOptions, base: string, expectedId?: string): Promise<void> {
  const packLabel = expectedId ?? base.replace(/\/$/, '');
  const manifest = await tryFetch(opts.fetchText, `${base}mod.yaml`);
  if (!manifest.ok) {
    errors.push({ pack: packLabel, file: 'mod.yaml', message: manifest.message });
    return;
  }
  const parsed = parseYaml(manifest.text, packLabel, 'mod.yaml');
  if (!parsed.ok) {
    errors.push(...parsed.errors);
    return;
  }
  const r = validate(ModSchema, parsed.data, packLabel, 'mod.yaml');
  if (!r.ok) {
    errors.push(...r.errors);
    return;
  }
  const mod: Mod = r.value;
  const pack = mod.id;
  if (expectedId && mod.id !== expectedId) {
    errors.push({ pack: packLabel, file: 'mod.yaml', path: 'id', message: `Pack id "${mod.id}" doesn't match its folder "${expectedId}"` });
    return;
  }
  if (registry.pack(pack)) {
    errors.push({ pack, file: 'mod.yaml', path: 'id', message: `Pack "${pack}" is loaded twice` });
    return;
  }
  if (!satisfies(GAME_VERSION, mod.game_version)) {
    errors.push({ pack, file: 'mod.yaml', path: 'game_version', message: `Requires game version ${mod.game_version}, this is ${GAME_VERSION}` });
  }
  mod.depends.forEach((dep, i) => {
    if (!registry.pack(dep)) errors.push({ pack, file: 'mod.yaml', path: `depends.${i}`, message: `Depends on "${dep}", which isn't loaded before it` });
  });
  const info: PackInfo = { id: pack, name: mod.name, version: mod.version, allowNc: mod.allow_nc, base };
  registry.packs.push(info);

  const seenInPack = new Map<string, Origin>();
  for (const kind of FILE_KINDS) {
    for (const file of mod.files[kind] ?? []) {
      const content = await tryFetch(opts.fetchText, `${base}${file}`);
      if (!content.ok) {
        errors.push({ pack, file, message: content.notFound ? 'File not found (listed in mod.yaml)' : content.message });
        continue;
      }
      const raw = splitFile(kind, file, content.text, pack, errors);
      for (const entry of raw) {
        const origin: Origin = { pack, file, path: entry.path };
        const prev = seenInPack.get(entry.id);
        if (prev) {
          errors.push({ pack, file, path: entry.path.map(String).join('.'), message: `Duplicate id "${entry.id}" (also in ${prev.file})` });
          continue;
        }
        seenInPack.set(entry.id, origin);
        const existing = registry.get(entry.id);
        if (existing) registry.overrides.push(`${pack} overrides ${entry.id} (from ${existing.origin.pack}/${existing.origin.file})`);
        registry.removed.delete(entry.id);
        registry.entries.set(entry.id, { value: entry.value, origin });
      }
    }
  }

  // Patches apply after this pack's own files, in order.
  mod.patches.forEach((patch, i) => {
    const path = `patches.${i}`;
    const target = registry.get(patch.target);
    if (!target) {
      errors.push({ pack, file: 'mod.yaml', path: `${path}.target`, message: `Patch target "${patch.target}" doesn't exist` });
      return;
    }
    const origin: Origin = { pack, file: 'mod.yaml', path: ['patches', i] };
    if (patch.op === 'remove') {
      registry.entries.delete(patch.target);
      registry.removed.set(patch.target, origin);
      registry.overrides.push(`${pack} removes ${patch.target}`);
      return;
    }
    if (patch.value === undefined) {
      errors.push({ pack, file: 'mod.yaml', path: `${path}.value`, message: 'Required' });
      return;
    }
    const ns = patch.target.split('/')[0]!;
    const schema = ENTRY_SCHEMAS[ns];
    const merged = isPlainObject(target.value) ? deepMerge(target.value, patch.value) : patch.value;
    if (!schema) {
      errors.push({ pack, file: 'mod.yaml', path: `${path}.target`, message: `Can't patch "${ns}" entries` });
      return;
    }
    const v = validate(schema, merged, pack, 'mod.yaml', ['patches', i, 'value']);
    if (!v.ok) {
      errors.push(...v.errors);
      return;
    }
    registry.entries.set(patch.target, { value: v.value, origin: target.origin, patchedBy: [...(target.patchedBy ?? []), origin] });
    registry.overrides.push(`${pack} patches ${patch.target}`);
  });
}

/** Parse one file and split it into validated, namespaced entries. Invalid entries are skipped with errors. */
function splitFile(kind: FileKind, file: string, text: string, pack: string, errors: ContentError[]): RawEntry[] {
  if (kind === 'dialogue') {
    const name = file.replace(/^dialogue\//, '');
    return [{ id: `dialogue/${name}`, value: text, path: [] }];
  }
  const parsed = parseYaml(text, pack, file);
  if (!parsed.ok) {
    errors.push(...parsed.errors);
    return [];
  }
  const data = parsed.data;
  const out: RawEntry[] = [];
  const one = (ns: string, value: unknown, path: PropertyKey[], idOf: (v: Record<string, unknown>) => string = (v) => String(v.id)) => {
    const r = validate(ENTRY_SCHEMAS[ns]!, value, pack, file, path);
    if (!r.ok) errors.push(...r.errors);
    else out.push({ id: `${ns}/${idOf(r.value as Record<string, unknown>)}`, value: r.value, path });
  };
  const list = (ns: string, value: unknown, path: PropertyKey[]) => {
    if (!Array.isArray(value)) {
      errors.push({ pack, file, path: path.map(String).join('.'), message: 'Expected a list' });
      return;
    }
    value.forEach((v, i) => one(ns, v, [...path, i]));
  };
  /** Checks a top-level object has exactly the given keys (strict shell). */
  const shell = (keys: string[], optional: string[] = []): Record<string, unknown> | null => {
    if (!isPlainObject(data)) {
      errors.push({ pack, file, message: 'Expected a mapping at the top level' });
      return null;
    }
    let ok = true;
    for (const k of Object.keys(data)) if (!keys.includes(k) && !optional.includes(k)) {
      errors.push({ pack, file, path: k, message: 'Unknown field' });
      ok = false;
    }
    for (const k of keys) if (!(k in data)) {
      errors.push({ pack, file, path: k, message: 'Required' });
      ok = false;
    }
    return ok ? data : null;
  };

  let obj: Record<string, unknown> | null;
  switch (kind) {
    case 'config':
      one('config', data, [], () => 'main');
      break;
    case 'npcs':
      one('npc', data, []);
      break;
    case 'quests':
      one('quest', data, []);
      break;
    case 'items':
      list('item', data, []);
      break;
    case 'audio':
      list('audio', data, []);
      break;
    case 'map':
      if ((obj = shell(['regions']))) list('region', obj.regions, ['regions']);
      break;
    case 'lineup':
      if ((obj = shell(['stage', 'changeover_audio', 'acts'], ['sign']))) {
        one('lineup', { stage: obj.stage, changeover_audio: obj.changeover_audio, ...(obj.sign === undefined ? {} : { sign: obj.sign }) }, [], () => 'main');
        list('act', obj.acts, ['acts']);
      }
      break;
    case 'names':
      if ((obj = shell(['acts']))) {
        const names = obj.acts;
        if (!isPlainObject(names)) errors.push({ pack, file, path: 'acts', message: 'Expected a mapping of act id → name' });
        else for (const [k, v] of Object.entries(names)) {
          const idOk = Id.safeParse(k).success;
          if (!idOk) errors.push({ pack, file, path: `acts.${k}`, message: 'Invalid act id' });
          else one('name', v, ['acts', k], () => `acts.${k}`);
        }
      }
      break;
  }
  return out;
}

type FetchResult = { ok: true; text: string } | { ok: false; notFound: boolean; message: string };

async function tryFetch(fetchText: (p: string) => Promise<string>, path: string): Promise<FetchResult> {
  try {
    return { ok: true, text: await fetchText(path) };
  } catch (e) {
    const notFound = e instanceof FileNotFound;
    return { ok: false, notFound, message: notFound ? 'File not found' : `Couldn't load: ${(e as Error).message ?? String(e)}` };
  }
}
