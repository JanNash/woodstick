/**
 * npm run gen-audio [-- --force]
 * Generates the CC0 placeholder audio (plan §0.6) for every manifest entry marked
 * `generated: true`, at the category's §6.2 loudness target. Output is gitignored and
 * byte-identical on every machine (seeded). Unchanged recipes are skipped.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { encodeWav, normalise } from './audio/dsp.ts';
import { acousticStrum, bandJam, chatter, fireCrackle, testClick, tuning, type ProgressionName, type Rendered } from './audio/recipes.ts';
import { loadContentFromDisk } from './nodeContent.ts';
import type { AudioEntry } from '../src/content/schemas/audio.ts';

const GENERATOR_VERSION = 2;

/** Loudness targets per category (plan §6.2; ambienceSpot like voices). */
const LUFS: Record<AudioEntry['category'], number> = { stage: -16, music: -20, voices: -22, ambience: -26, ambienceSpot: -22, sfx: -20 };

type Recipe =
  | { kind: 'acousticStrum'; bpm: number }
  | { kind: 'bandJam'; bpm: number; progression: ProgressionName; drive: number }
  | { kind: 'tuning' }
  | { kind: 'chatter'; voices: number; seconds: number }
  | { kind: 'fireCrackle'; seconds: number }
  | { kind: 'testClick' };

const RECIPES: Record<string, Recipe> = {
  guitar_campfire_1: { kind: 'acousticStrum', bpm: 92 },
  chatter_group_1: { kind: 'chatter', voices: 3, seconds: 30 },
  fire_crackle: { kind: 'fireCrackle', seconds: 12 },
  stage_tuning: { kind: 'tuning' },
  stage_act_1: { kind: 'bandJam', bpm: 112, progression: 'blues', drive: 3 },
  test_click: { kind: 'testClick' },
};

function render(id: string, r: Recipe): Rendered {
  switch (r.kind) {
    case 'acousticStrum': return acousticStrum(id, r.bpm);
    case 'bandJam': return bandJam(id, r.bpm, r.progression, r.drive);
    case 'tuning': return tuning(id);
    case 'chatter': return chatter(id, r.voices, r.seconds);
    case 'fireCrackle': return fireCrackle(id, r.seconds);
    case 'testClick': return testClick();
  }
}

const force = process.argv.includes('--force');
const { registry, errors } = await loadContentFromDisk({ fileExists: undefined });
const manifestErrors = errors.filter((e) => e.file.endsWith('audio.yaml'));
if (manifestErrors.length) {
  console.error('Fix the audio manifest first (npm run validate).');
  process.exit(1);
}

let generated = 0;
let skipped = 0;
let failed = false;
for (const [, entry] of registry.list<AudioEntry>('audio')) {
  const a = entry.value;
  if (!a.source.generated) continue;
  const pack = registry.pack(entry.origin.pack)!;
  const recipe = RECIPES[a.id];
  if (!recipe) {
    console.error(`✖ ${pack.id}/audio/audio.yaml: ${a.id}: no placeholder recipe (add one to tools/gen-placeholder-audio.ts)`);
    failed = true;
    continue;
  }
  if (!a.files.wav) {
    console.error(`✖ ${pack.id}/audio/audio.yaml: ${a.id}: generated entries need files.wav`);
    failed = true;
    continue;
  }
  const out = `${pack.base}audio/${a.files.wav}`;
  const cachePath = `${pack.base}audio/.placeholders.json`;
  const cache: Record<string, string> = JSON.parse(await readFile(cachePath, 'utf8').catch(() => '{}'));
  const hash = createHash('sha256').update(JSON.stringify({ GENERATOR_VERSION, recipe, category: a.category, id: a.id })).digest('hex').slice(0, 16);
  const exists = await readFile(out).then(() => true, () => false);
  const rendered = render(a.id, recipe);
  const expected = rendered.loop;
  if (a.loop && (Math.abs(a.loop.start - expected.start) > 0.001 || Math.abs(a.loop.end - expected.end) > 0.001)) {
    console.error(`✖ ${pack.id}/audio/audio.yaml: ${a.id}: loop must be { start: ${expected.start}, end: ${expected.end.toFixed(4)} } for this recipe`);
    failed = true;
    continue;
  }
  if (!force && exists && cache[a.id] === hash) {
    skipped++;
    continue;
  }
  for (const ch of rendered.channels) normalise(ch, LUFS[a.category]);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, encodeWav(rendered.channels));
  cache[a.id] = hash;
  await writeFile(cachePath, JSON.stringify(cache, null, 2) + '\n');
  generated++;
}
console.log(`Placeholder audio: ${generated} generated, ${skipped} up to date.`);
if (failed) process.exit(1);
