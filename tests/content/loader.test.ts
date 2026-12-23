import { describe, expect, it } from 'vitest';
import { basePack, load } from './helpers.ts';

describe('content loader: valid content', () => {
  it('loads the fixture pack without errors', async () => {
    const { messages, registry } = await load(basePack());
    expect(messages).toEqual([]);
    expect(registry.npcs.map((n) => n.id)).toEqual(['sunny']);
    expect(registry.actName('act_b')).toBe('Act B & Friends');
    expect(registry.compiledDialogue.has('sunny.ink')).toBe(true);
    expect(registry.config?.player.walk_speed).toBe(1.4); // default applied
  });
});

describe('content loader: error messages name file and field', () => {
  it('M1 AC: a typo `nmae:` gives Required + Unknown field', async () => {
    const files = basePack();
    files['base/npcs/sunny.yaml'] = files['base/npcs/sunny.yaml']!.replace('name: Sunny', 'nmae: Sunny');
    const { messages } = await load(files);
    expect(messages).toContain('base/npcs/sunny.yaml: name: Required');
    expect(messages).toContain('base/npcs/sunny.yaml: nmae: Unknown field');
  });

  it('unknown nested key has the full path', async () => {
    const files = basePack();
    files['base/npcs/sunny.yaml'] = files['base/npcs/sunny.yaml']!.replace('build: 0.3', 'build: 0.3, hiar: long');
    const { messages } = await load(files);
    expect(messages).toContain('base/npcs/sunny.yaml: look.hiar: Unknown field');
  });

  it('wrong type', async () => {
    const files = basePack();
    files['base/npcs/sunny.yaml'] = files['base/npcs/sunny.yaml']!.replace('height: 1.65', 'height: tall');
    const { messages } = await load(files);
    expect(messages).toContain('base/npcs/sunny.yaml: look.height: Invalid input: expected number, received string');
  });

  it('list entries keep their index in the path', async () => {
    const files = basePack();
    files['base/lineup.yaml'] = files['base/lineup.yaml']!.replace('from: "Sat 20:30"', 'from: "Sat 8pm"');
    const { messages } = await load(files);
    expect(messages).toContain('base/lineup.yaml: acts.1.from: Expected a festival time like "Sat 19:00" (Fri–Mon, 24 h)');
  });

  it('YAML syntax errors carry the line', async () => {
    const files = basePack();
    files['base/items.yaml'] = '- { id: harmonica, name: Harmonica\n- broken: [\n';
    const { messages } = await load(files);
    expect(messages.some((m) => /^base\/items\.yaml:\d+: YAML: /.test(m))).toBe(true);
  });

  it('a file listed in mod.yaml but missing', async () => {
    const files = basePack();
    delete files['base/items.yaml'];
    const { messages } = await load(files);
    expect(messages).toContain('base/items.yaml: File not found (listed in mod.yaml)');
  });

  it('a fetch failure other than not-found is reported as such (e.g. CORS for ?mods=)', async () => {
    const { messages } = await load(basePack(), {
      extraPacks: ['https://other.test/p/'],
      fetchText: async (p) => {
        if (p.startsWith('https://')) throw new TypeError('Failed to fetch');
        const files = basePack();
        const key = p.replace(/^mods\//, '');
        if (!(key in files)) throw new Error('unexpected');
        return files[key]!;
      },
    });
    expect(messages).toContain("https://other.test/p/mod.yaml: Couldn't load: Failed to fetch");
  });

  it('INCLUDE in Ink is rejected with its line', async () => {
    const { messages } = await load(basePack({ 'base/dialogue/sunny.ink': 'INCLUDE other.ink\n=== start ===\nHi\n-> END\n' }));
    expect(messages).toEqual(["base/dialogue/sunny.ink:1: Ink: INCLUDE isn't supported (one dialogue file per NPC)"]);
  });

  it('M1 AC: a broken Ink choice shows file and line (offset for the prepended EXTERNALs)', async () => {
    const files = basePack({ 'base/dialogue/sunny.ink': '=== start ===\nHi.\n* [Bye -> END\n' });
    const { messages } = await load(files);
    expect(messages).toEqual([
      "base/dialogue/sunny.ink:3: Ink: Expected closing ']' for weave-style option but saw '-> END'",
    ]);
  });

  it('an unknown or misspelt Ink tag is reported with its line', async () => {
    const files = basePack({ 'base/dialogue/sunny.ink': '=== start ===\nHi. # speaker: sunny # flga: x\nBye. # quest start q // # nope\nRoom #4 is free, room \\#5 too.\nOk. # flag: Met-Sunny\n* [Pick # flag: fine]\n-> END\n' });
    const { messages } = await load(files);
    const use = '(use # speaker:, # flag:, # quest:, # give:, # take:; write \\# for a literal #)';
    expect(messages).toEqual([
      `base/dialogue/sunny.ink:2: Ink: unknown tag "#flga" ${use}`,
      `base/dialogue/sunny.ink:3: Ink: unknown tag "#quest" ${use}`,
      `base/dialogue/sunny.ink:4: Ink: unknown tag "#4" ${use}`,
      'base/dialogue/sunny.ink:5: Ink: flag "Met-Sunny" must be lowercase letters, digits and _',
    ]);
  });

  it('an Ink file without the start knot', async () => {
    const files = basePack({ 'base/dialogue/sunny.ink': '=== hello ===\nHi.\n-> END\n' });
    const { messages } = await load(files);
    expect(messages).toContain('base/dialogue/sunny.ink: Ink: missing the "=== start ===" knot (the entry point)');
  });

  it('a condition with two operators or a misspelt operator', async () => {
    const files = basePack();
    files['base/quests/q.yaml'] = files['base/quests/q.yaml']!
      .replace('complete_when: { has_item: harmonica }', 'complete_when: { has_item: harmonica, flag: x }')
      .replace('while: { quest_state: { q: active } }', 'while: { quest_sate: { q: active } }');
    const { messages } = await load(files);
    expect(messages).toContain(
      'base/quests/q.yaml: objectives.0.complete_when: A condition needs exactly one operator (all, any, not, flag, has_item, quest_state, time_between, act_playing)',
    );
    expect(messages).toContain('base/quests/q.yaml: spawns.0.while.quest_sate: Unknown field');
  });
});

describe('content loader: cross-references', () => {
  it('unknown references', async () => {
    const files = basePack();
    files['base/npcs/sunny.yaml'] = files['base/npcs/sunny.yaml']!.replace('home: tent_1', 'home: fire_1').replace('area: field', 'area: nowhere');
    files['base/quests/q.yaml'] = files['base/quests/q.yaml']!.replace('has_item: harmonica', 'has_item: kazoo');
    const { messages } = await load(files);
    expect(messages).toContain('base/npcs/sunny.yaml: home: "fire_1" is a campfire, not a tent');
    expect(messages).toContain('base/npcs/sunny.yaml: schedule.0.area: Unknown area "nowhere"');
    expect(messages).toContain('base/quests/q.yaml: objectives.0.complete_when.has_item: Unknown item "kazoo"');
  });

  it('overlapping acts and schedule entries', async () => {
    const files = basePack();
    files['base/lineup.yaml'] = files['base/lineup.yaml']!.replace('from: "Sat 20:30"', 'from: "Sat 19:30"');
    files['base/npcs/sunny.yaml'] = files['base/npcs/sunny.yaml']!.replace('from: "Sat 18:00", to: "Sun 02:00"', 'from: "Sat 17:00", to: "Sun 02:00"');
    const { messages } = await load(files);
    expect(messages).toContain('base/lineup.yaml: acts.1.from: Overlaps act "act_a" (base/lineup.yaml, ends Sat 20:00)');
    expect(messages).toContain('base/npcs/sunny.yaml: schedule.1.from: Overlaps the previous entry (ends Sat 18:00)');
  });

  it('a sound gives exactly one of audio or feed', async () => {
    const files = basePack();
    files['base/map.yaml'] += '    sounds:\n      - { id: both, audio: x, feed: stage, at: { x: 0, z: 0 } }\n';
    const { messages } = await load(files);
    expect(messages).toContain('base/map.yaml: regions.0.sounds.0: Give exactly one of audio or feed');
  });

  it('when_occupied needs a prop', async () => {
    const files = basePack();
    files['base/map.yaml'] += '    sounds:\n      - { id: c, audio: x, at: { x: 0, z: 0 }, when_occupied: true }\n';
    const { messages } = await load(files);
    expect(messages).toContain('base/map.yaml: regions.0.sounds.0.when_occupied: when_occupied needs a prop');
  });

  it('a lineup sign must be a sign prop', async () => {
    const files = basePack();
    files['base/lineup.yaml'] = files['base/lineup.yaml']!.replace('stage: stage', 'stage: stage\nsign: fire_1');
    const { messages } = await load(files);
    expect(messages).toContain('base/lineup.yaml: sign: "fire_1" is a campfire, not a sign');
  });

  it('a stage feed needs a lineup', async () => {
    const files = basePack();
    files['base/map.yaml'] += '    sounds:\n      - { id: fed, feed: stage, at: { x: 0, z: 0 } }\n';
    delete files['base/lineup.yaml'];
    files['base/mod.yaml'] = files['base/mod.yaml']!.replace('  lineup: [lineup.yaml]\n', '');
    const { messages } = await load(files);
    expect(messages).toContain('base/map.yaml: regions.0.sounds.0.feed: A stage feed needs a lineup.yaml');
  });

  it('a loop with a bpm must hold whole beats', async () => {
    const files = basePack();
    files['base/audio/audio.yaml'] = files['base/audio/audio.yaml']!.replace('  bpm: 92\n', '  bpm: 92\n  loop: { start: 0, end: 21 }\n');
    const { messages } = await load(files);
    expect(messages).toContain('base/audio/audio.yaml: 0.loop: Loop is 32.20 beats at 92 bpm; make it a whole number of beats');
  });

  it('strum needs a guitar; seated activities need a place', async () => {
    const files = basePack();
    files['base/npcs/sunny.yaml'] = files['base/npcs/sunny.yaml']!.replace('activity: sit, place: fire_1', 'activity: strum, place: fire_1');
    files['base/npcs/sunny.yaml'] += '  - { from: "Sun 02:00", to: "Sun 03:00", activity: talk, area: field }\n';
    const { messages } = await load(files);
    expect(messages).toEqual(expect.arrayContaining([
      'base/npcs/sunny.yaml: schedule.1.activity: strum needs look.prop: guitar',
      'base/npcs/sunny.yaml: schedule.2: talk needs a place (a prop to sit at)',
    ]));
  });

  it('checks map sound emitters: audio id, prop and category', async () => {
    const files = basePack();
    files['base/audio/audio.yaml'] += `- id: bed
  category: ambience
  files: { wav: stage/tuning.wav }
  source: { title: B, author: woodstick, license: CC0-1.0 }
`;
    files['base/map.yaml'] = files['base/map.yaml']!.replace(
      '    areas:',
      `    sounds:
      - { id: s1, audio: nope, at: { x: 0, z: 0 } }
      - { id: s2, audio: guitar, prop: missing_prop }
      - { id: s3, audio: bed, at: { x: 0, z: 0 } }
      - { id: s3, audio: guitar, prop: stage, at: { x: 1, z: 1 } }
    areas:`,
    );
    const { messages } = await load(files);
    expect(messages).toEqual(expect.arrayContaining([
      'base/map.yaml: regions.0.sounds.3: Give exactly one of prop or at',
    ]));
    // Schema errors stop that region; check the cross-refs without the bad entry.
    files['base/map.yaml'] = files['base/map.yaml']!.replace('      - { id: s3, audio: guitar, prop: stage, at: { x: 1, z: 1 } }\n', '');
    const second = await load(files);
    expect(second.messages).toEqual(expect.arrayContaining([
      'base/map.yaml: regions.0.sounds.0.audio: Unknown audio id "nope"',
      'base/map.yaml: regions.0.sounds.1.prop: Unknown prop "missing_prop" in region hill',
      "base/map.yaml: regions.0.sounds.2.audio: Audio \"bed\" is category ambience; positional sources can't be ambience beds",
    ]));
  });

  it('checks the ambience beds: audio id and category', async () => {
    const files = basePack();
    files['base/config.yaml'] = files['base/config.yaml']!.replace('audio:\n', 'audio:\n  beds: { day: nope, night: guitar }\n');
    expect((await load(files)).messages).toEqual(expect.arrayContaining([
      'base/config.yaml: audio.beds.day: Unknown audio id "nope"',
      'base/config.yaml: audio.beds.night: Audio "guitar" is category music; beds need category ambience',
    ]));
  });

  it('two emitters in one sync group must not play the same signal (comb filtering)', async () => {
    const files = basePack();
    files['base/map.yaml'] = files['base/map.yaml']!.replace(
      '    areas:',
      `    sounds:
      - { id: pa_l, audio: stage_a, sync: pa, channel: 0, at: { x: -5, z: -30 } }
      - { id: pa_r, audio: stage_a, sync: pa, channel: 1, at: { x: 5, z: -30 } }
      - { id: pa_x, audio: stage_a, sync: pa, channel: 1, at: { x: 9, z: -30 } }
      - { id: fire_a, audio: guitar, at: { x: 0, z: 0 } }
      - { id: fire_b, audio: guitar, at: { x: 3, z: 0 } }
    areas:`,
    );
    const { messages } = await load(files);
    expect(messages).toContain('base/map.yaml: regions.0.sounds.2: "pa_x" plays the same signal as "pa_r" in sync group pa (comb filtering); use another channel or file');
    expect(messages.filter((m) => m.includes('comb filtering'))).toHaveLength(1);
  });

  it('the lineup stage must be a prop of kind stage (not a platform)', async () => {
    const files = basePack();
    files['base/map.yaml'] = files['base/map.yaml']!.replace(
      "    areas:",
      "      - { id: mixer, kind: platform, at: { x: 0, z: -10 }, shape: { box: { w: 4, d: 3, h: 2 } } }\n    areas:",
    );
    files['base/lineup.yaml'] = files['base/lineup.yaml']!.replace('stage: stage', 'stage: mixer');
    const { messages } = await load(files);
    expect(messages).toContain('base/lineup.yaml: stage: "mixer" is a platform, not a stage');
  });

  it('strum bpm must match the attached audio asset', async () => {
    const files = basePack();
    files['base/npcs/sunny.yaml'] = files['base/npcs/sunny.yaml']!.replace('bpm: 92', 'bpm: 96');
    const { messages } = await load(files);
    expect(messages).toContain('base/npcs/sunny.yaml: bpm: bpm 96 doesn\'t match audio "guitar" (bpm 92)');
  });

  it('act without a parody name', async () => {
    const files = basePack({ 'base/names.yaml': 'acts:\n  act_a: "A"\n' });
    const { messages } = await load(files);
    expect(messages).toContain('base/lineup.yaml: acts.1.id: No name for act "act_b" in names.yaml');
  });

  it('missing audio file (validate CLI checks files exist)', async () => {
    const files = basePack();
    delete files['base/audio/music/guitar.wav'];
    const { messages } = await load(files);
    expect(messages).toContain('base/audio/audio.yaml: 0.files.wav: Audio file not found: audio/music/guitar.wav (run `npm run gen-audio`)');
  });

  it('licences: NC needs allow_nc; --commercial lists every NC file', async () => {
    const files = basePack();
    files['base/mod.yaml'] = files['base/mod.yaml']!.replace('allow_nc: true', 'allow_nc: false');
    expect((await load(files)).messages).toContain(
      "base/audio/audio.yaml: 1.source.license: CC-BY-NC-4.0 isn't allowed in this pack (set allow_nc: true in mod.yaml)",
    );
    expect((await load(basePack(), { commercial: true })).messages).toEqual([
      'base/audio/audio.yaml: 1.source.license: Non-commercial licence CC-BY-NC-4.0 (replace for a commercial build)',
    ]);
  });

  it('CC-BY needs a url', async () => {
    const files = basePack();
    files['base/audio/audio.yaml'] = files['base/audio/audio.yaml']!.replace(', url: "https://freesound.org/s/1/"', '');
    const { messages } = await load(files);
    expect(messages).toContain('base/audio/audio.yaml: 1.source.url: CC-BY licences need a url for attribution');
  });
});
