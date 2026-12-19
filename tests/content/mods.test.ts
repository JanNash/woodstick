import { describe, expect, it } from 'vitest';
import { basePack, load, type Files } from './helpers.ts';

const MOD = (body: string) => `id: m
name: Mod
version: 0.1.0
game_version: ">=0.1 <0.2"
depends: [base]
${body}`;

function withMod(modYaml: string, extra: Files = {}): Files {
  const files = basePack();
  files['index.json'] = JSON.stringify({ packs: ['base', 'm'] });
  files['m/mod.yaml'] = modYaml;
  return { ...files, ...extra };
}

describe('merge and override rules', () => {
  it('later pack replaces an entry whole and logs it', async () => {
    const { messages, registry } = await load(
      withMod(MOD('files:\n  names: [names.yaml]\n'), { 'm/names.yaml': 'acts:\n  act_a: "Renamed"\n' }),
    );
    expect(messages).toEqual([]);
    expect(registry.actName('act_a')).toBe('Renamed');
    expect(registry.actName('act_b')).toBe('Act B & Friends'); // untouched
    expect(registry.overrides).toContain('m overrides name/acts.act_a (from base/names.yaml)');
  });

  it('merge patch deep-merges objects and replaces arrays', async () => {
    const { messages, registry } = await load(
      withMod(MOD(`files: {}
patches:
  - target: npc/sunny
    op: merge
    value:
      look: { tint: "#ff0000" }
      schedule: [ { from: "Sat 18:00", to: "Sun 04:00", activity: dance, area: field } ]
`)),
    );
    expect(messages).toEqual([]);
    const sunny = registry.get<{ look: { tint: string; height: number }; schedule: unknown[] }>('npc/sunny')!.value;
    expect(sunny.look).toMatchObject({ tint: '#ff0000', height: 1.65 });
    expect(sunny.schedule).toHaveLength(1);
    expect(registry.overrides).toContain('m patches npc/sunny');
  });

  it('a patched entry is re-validated', async () => {
    const { messages } = await load(withMod(MOD('files: {}\npatches:\n  - { target: npc/sunny, op: merge, value: { look: { height: 9 } } }\n')));
    expect(messages).toContain('m/mod.yaml: patches.0.value.look.height: Too big: expected number to be <=2.1');
  });

  it('a patch with a missing target is an error', async () => {
    const { messages } = await load(withMod(MOD('files: {}\npatches:\n  - { target: npc/nobody, op: remove }\n')));
    expect(messages).toEqual(['m/mod.yaml: patches.0.target: Patch target "npc/nobody" doesn\'t exist']);
  });

  it('removing an NPC a quest names as giver: error names both files', async () => {
    const { messages } = await load(withMod(MOD('files: {}\npatches:\n  - { target: npc/sunny, op: remove }\n')));
    expect(messages).toContain('base/quests/q.yaml: giver: NPC "sunny" was removed by m/mod.yaml');
  });

  it('patches apply in pack order (a later pack sees an earlier patch)', async () => {
    const files = withMod(MOD('files: {}\npatches:\n  - { target: npc/sunny, op: merge, value: { name: "First" } }\n'));
    files['index.json'] = JSON.stringify({ packs: ['base', 'm', 'n'] });
    files['n/mod.yaml'] = MOD('files: {}\npatches:\n  - { target: npc/sunny, op: merge, value: { name: "Second" } }\n').replace('id: m', 'id: n');
    const { messages, registry } = await load(files);
    expect(messages).toEqual([]);
    expect(registry.get<{ name: string }>('npc/sunny')!.value.name).toBe('Second');
  });

  it('pack checks: base first, id matches folder, depends, game_version', async () => {
    const files = withMod(MOD('files: {}\n').replace('depends: [base]', 'depends: [other]').replace('>=0.1 <0.2', '>=0.2'));
    files['index.json'] = JSON.stringify({ packs: ['m', 'base'] });
    const { messages } = await load(files);
    expect(messages).toContain('mods/index.json: packs.0: The base pack must be first');
    expect(messages).toContain('m/mod.yaml: game_version: Requires game version >=0.2, this is 0.1.0');
    expect(messages).toContain('m/mod.yaml: depends.0: Depends on "other", which isn\'t loaded before it');
  });

  it('`?mods=` extra pack URLs load after index.json', async () => {
    const files = basePack({ 'https://x.test/p/mod.yaml': MOD('files:\n  names: [names.yaml]\n').replace('id: m', 'id: extra'), 'https://x.test/p/names.yaml': 'acts:\n  act_a: "Remote"\n' });
    const { messages, registry } = await load(files, { extraPacks: ['https://x.test/p'] });
    expect(messages).toEqual([]);
    expect(registry.actName('act_a')).toBe('Remote');
  });

  it('duplicate ids within one pack', async () => {
    const files = basePack({ 'base/items.yaml': '- { id: harmonica, name: A, model: small_box, color: "#000000" }\n- { id: harmonica, name: B, model: small_box, color: "#000000" }\n' });
    const { messages } = await load(files);
    expect(messages).toContain('base/items.yaml: 1: Duplicate id "item/harmonica" (also in items.yaml)');
  });
});
