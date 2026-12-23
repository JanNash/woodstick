import type { ContentError } from './errors.ts';
import { inkReferences } from './inkCompiler.ts';
import type { LoadOptions } from './loader.ts';
import type { ContentRegistry, Entry, LineupMeta } from './registry.ts';
import { isNc, type AudioEntry, type Condition, type Config, type Npc, type Quest, type Region } from './schemas/index.ts';
import type { Act } from './schemas/lineup.ts';
import { parseFestivalTime } from './time.ts';

/**
 * Cross-reference checks on the merged registry (plan §5.4 step 5). Each error names the
 * file and field that holds the bad reference; a reference to something a patch removed
 * also names the patch's file.
 */
/** Categories that can be positional sources (ambience beds are stereo and non-positional). */
const SEATED_ACTIVITIES = new Set(['sit', 'strum', 'talk']);
const POSITIONAL = new Set(['stage', 'music', 'voices', 'ambienceSpot', 'sfx']);

export async function checkCrossReferences(reg: ContentRegistry, opts: Pick<LoadOptions, 'fileExists' | 'commercial'>): Promise<ContentError[]> {
  const errors: ContentError[] = [];
  const at = (entry: Entry, sub: string, message: string) => {
    const path = [...entry.origin.path.map(String), ...(sub ? [sub] : [])].join('.');
    const patched = entry.patchedBy?.length ? ` (entry patched by ${entry.patchedBy.map((o) => `${o.pack}/${o.file}`).join(', ')})` : '';
    errors.push({ pack: entry.origin.pack, file: entry.origin.file, path, message: message + patched });
  };
  const missing = (kind: string, ns: string, id: string): string => {
    const removedBy = reg.removed.get(`${ns}/${id}`);
    return removedBy ? `${kind} "${id}" was removed by ${removedBy.pack}/${removedBy.file}` : `Unknown ${kind} "${id}"`;
  };

  // Places and areas: ids are global across regions.
  const props = new Map<string, { region: Region; kind: string }>();
  const areas = new Set<string>();
  for (const [, entry] of reg.list<Region>('region')) {
    entry.value.props.forEach((p, i) => {
      if (props.has(p.id) || areas.has(p.id)) at(entry, `props.${i}.id`, `Duplicate place id "${p.id}"`);
      props.set(p.id, { region: entry.value, kind: p.kind });
    });
    entry.value.areas.forEach((a, i) => {
      if (props.has(a.id) || areas.has(a.id)) at(entry, `areas.${i}.id`, `Duplicate place id "${a.id}"`);
      areas.add(a.id);
    });
  }

  // Config.
  const config = reg.get<NonNullable<ContentRegistry['config']>>('config/main');
  if (!config) {
    errors.push({ pack: reg.packs[0]?.id ?? 'base', file: 'config.yaml', message: 'No config.yaml in any pack' });
  } else {
    const region = reg.get<Region>(`region/${config.value.player.region}`);
    if (!region) at(config, 'player.region', missing('region', 'region', config.value.player.region));
    else {
      const b = region.value.bounds;
      const s = config.value.player.spawn;
      if (s.x < b.min_x || s.x > b.max_x || s.z < b.min_z || s.z > b.max_z) at(config, 'player.spawn', 'Spawn point is outside the region bounds');
    }
  }

  // Audio.
  const audio = (id: string) => reg.get<AudioEntry>(`audio/${id}`);
  for (const [, entry] of reg.list<AudioEntry>('audio')) {
    const a = entry.value;
    const pack = reg.pack(entry.origin.pack);
    if (isNc(a.source.license)) {
      if (opts.commercial) at(entry, 'source.license', `Non-commercial licence ${a.source.license} (replace for a commercial build)`);
      else if (!pack?.allowNc) at(entry, 'source.license', `${a.source.license} isn't allowed in this pack (set allow_nc: true in mod.yaml)`);
    }
    if (opts.fileExists && pack) {
      for (const [codec, rel] of Object.entries(a.files)) {
        if (rel && !(await opts.fileExists(`${pack.base}audio/${rel}`))) {
          const hint = a.source.generated ? ' (run `npm run gen-audio`)' : '';
          at(entry, `files.${codec}`, `Audio file not found: audio/${rel}${hint}`);
        }
      }
    }
  }

  // NPCs.
  for (const [, entry] of reg.list<Npc>('npc')) {
    const n = entry.value;
    if (n.dialogue && !reg.has(`dialogue/${n.dialogue}`)) at(entry, 'dialogue', missing('dialogue file', 'dialogue', n.dialogue));
    if (n.home) {
      const p = props.get(n.home);
      if (!p) at(entry, 'home', `Unknown place "${n.home}"`);
      else if (p.kind !== 'tent') at(entry, 'home', `"${n.home}" is a ${p.kind}, not a tent`);
    }
    n.schedule.forEach((s, i) => {
      if (s.place !== undefined && !props.has(s.place)) at(entry, `schedule.${i}.place`, `Unknown place "${s.place}"`);
      if (s.area !== undefined && !areas.has(s.area)) at(entry, `schedule.${i}.area`, `Unknown area "${s.area}"`);
      if (parseFestivalTime(s.from) >= parseFestivalTime(s.to)) at(entry, `schedule.${i}.to`, `Must be after from (${s.from})`);
      const next = n.schedule[i + 1];
      if (next && parseFestivalTime(next.from) < parseFestivalTime(s.to)) at(entry, `schedule.${i + 1}.from`, `Overlaps the previous entry (ends ${s.to})`);
    });
    if (n.audio !== undefined) {
      const a = audio(n.audio);
      if (!a) at(entry, 'audio', missing('audio id', 'audio', n.audio));
      else if (n.bpm !== undefined && a.value.bpm !== undefined && a.value.bpm !== n.bpm) {
        at(entry, 'bpm', `bpm ${n.bpm} doesn't match audio "${n.audio}" (bpm ${a.value.bpm})`);
      }
    }
    n.schedule.forEach((s, i) => {
      if (s.activity === 'strum' && n.look.prop !== 'guitar') at(entry, `schedule.${i}.activity`, 'strum needs look.prop: guitar');
      if (SEATED_ACTIVITIES.has(s.activity) && s.place === undefined) at(entry, `schedule.${i}`, `${s.activity} needs a place (a prop to sit at)`);
    });
    if (n.audio !== undefined) {
      const a = audio(n.audio);
      if (a && !POSITIONAL.has(a.value.category)) at(entry, 'audio', `Audio "${n.audio}" is category ${a.value.category}; positional sources can't be ambience beds`);
    }
    n.barks.forEach((b, i) => {
      if (!audio(b)) at(entry, `barks.${i}`, missing('audio id', 'audio', b));
    });
  }

  // Music with a bpm drives animation from the loop phase: a loop must hold whole beats,
  // or the beat would drift after every wrap (review M2).
  for (const [, entry] of reg.list<AudioEntry>('audio')) {
    const a = entry.value;
    if (a.bpm === undefined || a.loop === undefined) continue;
    const beats = ((a.loop.end - a.loop.start) * a.bpm) / 60;
    if (Math.abs(beats - Math.round(beats)) > 0.01) at(entry, 'loop', `Loop is ${beats.toFixed(2)} beats at ${a.bpm} bpm; make it a whole number of beats`);
  }

  // Ambience beds in the config.
  const cfg = reg.get<Config>('config/main');
  for (const phase of ['dawn', 'day', 'dusk', 'night'] as const) {
    const id = cfg?.value.audio.beds[phase];
    if (!cfg || id === undefined) continue;
    const a = audio(id);
    if (!a) at(cfg, `audio.beds.${phase}`, missing('audio id', 'audio', id));
    else if (a.value.category !== 'ambience') at(cfg, `audio.beds.${phase}`, `Audio "${id}" is category ${a.value.category}; beds need category ambience`);
  }

  // Static sound emitters in map regions.
  for (const [, entry] of reg.list<Region>('region')) {
    const ids = new Set<string>();
    entry.value.sounds.forEach((snd, i) => {
      if (ids.has(snd.id)) at(entry, `sounds.${i}.id`, `Duplicate sound id "${snd.id}"`);
      ids.add(snd.id);
      if (snd.audio !== undefined) {
        const a = audio(snd.audio);
        if (!a) at(entry, `sounds.${i}.audio`, missing('audio id', 'audio', snd.audio));
        else if (!POSITIONAL.has(a.value.category)) at(entry, `sounds.${i}.audio`, `Audio "${snd.audio}" is category ${a.value.category}; positional sources can't be ambience beds`);
      } else if (!reg.has('lineup/main')) at(entry, `sounds.${i}.feed`, 'A stage feed needs a lineup.yaml');
      if (snd.during !== undefined && !reg.has('lineup/main')) at(entry, `sounds.${i}.during`, 'Needs a lineup.yaml');
      if (snd.prop !== undefined && !entry.value.props.some((p) => p.id === snd.prop)) at(entry, `sounds.${i}.prop`, `Unknown prop "${snd.prop}" in region ${entry.value.id}`);
    });
    entry.value.stage_lights.forEach((l, i) => {
      if (!entry.value.props.some((p) => p.id === l.prop)) at(entry, `stage_lights.${i}.prop`, `Unknown prop "${l.prop}" in region ${entry.value.id}`);
    });
    // Two emitters in one sync group playing the same channel of the same audio send an
    // identical signal from two places: a comb filter that sweeps as you walk (review A1).
    const seen = new Map<string, string>();
    entry.value.sounds.forEach((snd, i) => {
      if (snd.sync === undefined) return;
      const key = `${snd.sync}|${snd.audio ?? `feed:${snd.feed}`}|${snd.channel ?? 'mono'}`;
      const other = seen.get(key);
      if (other) at(entry, `sounds.${i}`, `"${snd.id}" plays the same signal as "${other}" in sync group ${snd.sync} (comb filtering); use another channel or file`);
      else seen.set(key, snd.id);
    });
  }

  // Quests and items.
  const checkCondition = (entry: Entry, path: string, c: Condition) => {
    if ('all' in c) c.all.forEach((x, i) => checkCondition(entry, `${path}.all.${i}`, x));
    else if ('any' in c) c.any.forEach((x, i) => checkCondition(entry, `${path}.any.${i}`, x));
    else if ('not' in c) checkCondition(entry, `${path}.not`, c.not);
    else if ('has_item' in c) { if (!reg.has(`item/${c.has_item}`)) at(entry, `${path}.has_item`, missing('item', 'item', c.has_item)); }
    else if ('quest_state' in c) {
      for (const q of Object.keys(c.quest_state)) if (!reg.has(`quest/${q}`)) at(entry, `${path}.quest_state.${q}`, missing('quest', 'quest', q));
    } else if ('act_playing' in c) { if (!reg.has(`act/${c.act_playing}`)) at(entry, `${path}.act_playing`, missing('act', 'act', c.act_playing)); }
    else if ('time_between' in c) {
      if (parseFestivalTime(c.time_between[0]) >= parseFestivalTime(c.time_between[1])) at(entry, `${path}.time_between`, 'End must be after start');
    }
  };
  const playerRegion = config && reg.get<Region>(`region/${config.value.player.region}`)?.value;
  const spawnIds = new Set<string>();
  for (const [, entry] of reg.list<Quest>('quest')) {
    const q = entry.value;
    if (!reg.has(`npc/${q.giver}`)) at(entry, 'giver', missing('NPC', 'npc', q.giver));
    q.objectives.forEach((o, i) => checkCondition(entry, `objectives.${i}.complete_when`, o.complete_when));
    q.on_complete.forEach((a, i) => {
      const item = 'give' in a ? a.give : 'take' in a ? a.take : undefined;
      if (item !== undefined && !reg.has(`item/${item}`)) at(entry, `on_complete.${i}`, missing('item', 'item', item));
    });
    q.spawns.forEach((s, i) => {
      if (!reg.has(`item/${s.item}`)) at(entry, `spawns.${i}.item`, missing('item', 'item', s.item));
      checkCondition(entry, `spawns.${i}.while`, s.while);
      if (spawnIds.has(s.id)) at(entry, `spawns.${i}.id`, `Duplicate spawn id "${s.id}"`);
      spawnIds.add(s.id);
      const b = playerRegion?.bounds;
      if (b && (s.at.x < b.min_x || s.at.x > b.max_x || s.at.z < b.min_z || s.at.z > b.max_z)) at(entry, `spawns.${i}.at`, `Outside the bounds of region ${playerRegion.id}`);
    });
  }

  // Ids named in dialogue tags and queries. Files no NPC uses are left alone, so a mod can
  // remove an NPC without touching their dialogue.
  const usedDialogue = new Set(reg.npcs.map((n) => n.dialogue));
  for (const [file, entry] of reg.list<string>('dialogue')) {
    if (!usedDialogue.has(file)) continue;
    for (const r of inkReferences(entry.value)) {
      if (!reg.has(`${r.kind}/${r.id}`)) errors.push({ pack: entry.origin.pack, file: entry.origin.file, line: r.line, message: missing(r.kind === 'npc' ? 'NPC' : r.kind, r.kind, r.id) });
    }
  }

  // Lineup.
  const lineup = reg.get<LineupMeta>('lineup/main');
  if (lineup) {
    const p = props.get(lineup.value.stage);
    if (!p) at(lineup, 'stage', `Unknown place "${lineup.value.stage}"`);
    else if (p.kind !== 'stage') at(lineup, 'stage', `"${lineup.value.stage}" is a ${p.kind}, not a stage`);
    const sign = lineup.value.sign;
    if (sign !== undefined) {
      const sp = props.get(sign);
      if (!sp) at(lineup, 'sign', `Unknown place "${sign}"`);
      else if (sp.kind !== 'sign') at(lineup, 'sign', `"${sign}" is a ${sp.kind}, not a sign`);
      else if (!sp.region.props.some((q) => q.id === sign && 'box' in q.shape)) at(lineup, 'sign', `Sign "${sign}" needs a box shape`);
    }
    const ch = audio(lineup.value.changeover_audio);
    if (!ch) at(lineup, 'changeover_audio', missing('audio id', 'audio', lineup.value.changeover_audio));
  }
  const acts = reg.list<Act>('act').map(([, e]) => e);
  for (const entry of acts) {
    const a = entry.value;
    if (parseFestivalTime(a.from) >= parseFestivalTime(a.to)) at(entry, 'to', `Must be after from (${a.from})`);
    const au = audio(a.audio);
    if (!au) at(entry, 'audio', missing('audio id', 'audio', a.audio));
    else if (au.value.category !== 'stage') at(entry, 'audio', `Audio "${a.audio}" is category ${au.value.category}, not stage`);
    if (!reg.has(`name/acts.${a.id}`)) at(entry, 'id', `No name for act "${a.id}" in names.yaml`);
  }
  const sorted = [...acts].sort((x, y) => parseFestivalTime(x.value.from) - parseFestivalTime(y.value.from));
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (parseFestivalTime(cur.value.from) < parseFestivalTime(prev.value.to)) {
      at(cur, 'from', `Overlaps act "${prev.value.id}" (${prev.origin.pack}/${prev.origin.file}, ends ${prev.value.to})`);
    }
  }
  if (acts.length > 0 && !lineup) errors.push({ pack: acts[0]!.origin.pack, file: acts[0]!.origin.file, message: 'Acts without lineup metadata' });

  return errors;
}
