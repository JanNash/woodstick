import { FileNotFound, formatError } from '../../src/content/errors.ts';
import { loadContent, type LoadOptions } from '../../src/content/loader.ts';

/** In-memory mods folder: { 'index.json': ..., 'base/mod.yaml': ... }. */
export type Files = Record<string, string>;

export async function load(files: Files, opts: Partial<LoadOptions> = {}) {
  const result = await loadContent({
    modsRoot: 'mods/',
    fetchText: async (p) => {
      const key = p.replace(/^mods\//, '');
      if (!(key in files)) throw new FileNotFound(p);
      return files[key]!;
    },
    fileExists: async (p) => p.replace(/^mods\//, '') in files,
    ...opts,
  });
  return { ...result, messages: result.errors.map(formatError) };
}

export const BASE_MOD = `id: base
name: Base
version: 0.1.0
game_version: ">=0.1 <0.2"
allow_nc: true
files:
  config: [config.yaml]
  map: [map.yaml]
  npcs: [npcs/sunny.yaml]
  dialogue: [dialogue/sunny.ink]
  quests: [quests/q.yaml]
  items: [items.yaml]
  lineup: [lineup.yaml]
  names: [names.yaml]
  audio: [audio/audio.yaml]
`;

/** A small, valid base pack. Tests override single files. */
export function basePack(over: Files = {}): Files {
  return {
    'index.json': JSON.stringify({ packs: ['base'] }),
    'base/mod.yaml': BASE_MOD,
    'base/config.yaml': `clock: { start: "Sat 19:00", scale: 24 }
sim: { rate: 30, seed: t }
player: { region: hill, spawn: { x: 0, z: 10 } }
palette:
  - { sun_elevation: -10, sky_zenith: "#000000", sky_horizon: "#111111", sun_color: "#000000", sun_intensity: 0, ambient_sky: "#222222", ambient_ground: "#000000", ambient_intensity: 0.3, fog_color: "#000000", fog_density: 0.003, exposure: 1 }
  - { sun_elevation: 30, sky_zenith: "#3366aa", sky_horizon: "#aaccee", sun_color: "#ffffff", sun_intensity: 3, ambient_sky: "#ccddff", ambient_ground: "#554433", ambient_intensity: 1, fog_color: "#ccddee", fog_density: 0.0015, exposure: 1 }
moonlight: { color: "#8ea6d8", intensity: 0.5 }
audio:
  limiter: { threshold_db: -6, ratio: 8 }
  reverb: { decay: 1.2, early_ms: [43], seed: x }
  attention: { holders: [music], near: 3, range: 10, angle_full_deg: 20, angle_zero_deg: 60, tau: 0.5, duck: { stage: { db: -7, lpf: 5000 } } }
  categories:
    stage: { ref: 20, rolloff: 0.8, max_distance: 600, min_gain_db: -30, air_scale: 120, min_cutoff: 1500, reverb_send: [0.15, 0.5] }
    music: { ref: 2, rolloff: 1.0, max_distance: 60, air_scale: 35, min_cutoff: 1000, reverb_send: [0.05, 0.4] }
    voices: { ref: 1, rolloff: 1.4, max_distance: 25, air_scale: 25, min_cutoff: 1200, reverb_send: [0.05, 0.3] }
    ambienceSpot: { ref: 1, rolloff: 1.2, max_distance: 20, air_scale: 20, min_cutoff: 2000, reverb_send: [0.1, 0.1] }
    sfx: { ref: 1, rolloff: 1.0, max_distance: 15, reverb_send: [0, 0] }
`,
    'base/map.yaml': `regions:
  - id: hill
    name: Hill
    origin: { x: 0, z: 0 }
    bounds: { min_x: -50, max_x: 50, min_z: -50, max_z: 50 }
    terrain:
      bowl: { center: { x: 0, z: 0 }, flat_radius: 5, grade: 0.1 }
      noise: { amplitude: 0.5, scale: 10, seed: 1 }
    props:
      - { id: stage, kind: stage, at: { x: 0, z: -30 }, shape: { box: { w: 10, d: 5, h: 2 } } }
      - { id: fire_1, kind: campfire, at: { x: 5, z: 5 }, shape: { circle: { r: 0.8, h: 0.4 } } }
      - { id: tent_1, kind: tent, at: { x: -5, z: 5 }, shape: { box: { w: 2, d: 2.5, h: 1.4 } } }
    areas:
      - { id: field, center: { x: 0, z: 20 }, radius: 10 }
`,
    'base/npcs/sunny.yaml': `id: sunny
name: Sunny
look: { height: 1.65, build: 0.3, tint: "#c9a36b" }
dialogue: sunny.ink
home: tent_1
audio: guitar
bpm: 92
schedule:
  - { from: "Sat 10:00", to: "Sat 18:00", activity: wander, area: field }
  - { from: "Sat 18:00", to: "Sun 02:00", activity: sit, place: fire_1 }
`,
    'base/dialogue/sunny.ink': `=== start ===
Hi {npc_name("sunny")}. # speaker: sunny
* [Bye] -> END
`,
    'base/quests/q.yaml': `id: q
title: Q
summary: S
giver: sunny
objectives:
  - { id: find, text: Find it, complete_when: { has_item: harmonica } }
spawns:
  - { id: h, item: harmonica, at: { x: 1, z: 1 }, while: { quest_state: { q: active } } }
`,
    'base/items.yaml': `- { id: harmonica, name: Harmonica, model: small_box, color: "#b0b0b0" }
`,
    'base/lineup.yaml': `stage: stage
changeover_audio: tuning
acts:
  - { id: act_a, from: "Sat 19:00", to: "Sat 20:00", audio: stage_a, bpm: 100, band: [ { instrument: guitar } ] }
  - { id: act_b, from: "Sat 20:30", to: "Sat 22:00", audio: stage_a, bpm: 120, band: [ { instrument: drums } ] }
`,
    'base/names.yaml': `acts:
  act_a: "The Act A"
  act_b: "Act B & Friends"
`,
    'base/audio/audio.yaml': `- id: guitar
  category: music
  files: { wav: music/guitar.wav }
  bpm: 92
  source: { title: G, author: woodstick, license: CC0-1.0, generated: true }
- id: stage_a
  category: stage
  files: { wav: stage/a.wav }
  source: { title: A, author: someone, url: "https://freesound.org/s/1/", license: CC-BY-NC-4.0 }
- id: tuning
  category: stage
  files: { wav: stage/tuning.wav }
  source: { title: T, author: woodstick, license: CC0-1.0 }
`,
    'base/audio/music/guitar.wav': '',
    'base/audio/stage/a.wav': '',
    'base/audio/stage/tuning.wav': '',
    ...over,
  };
}
