import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { formatError } from '../../src/content/errors.ts';
import type { ContentRegistry } from '../../src/content/registry.ts';
import type { Npc } from '../../src/content/schemas/index.ts';
import type { Act } from '../../src/content/schemas/lineup.ts';
import { parseFestivalTime } from '../../src/content/time.ts';
import { createSimFromContent, LocalSink } from '../../src/sim/index.ts';
import { loadContentFromDisk, MODS_ROOT } from '../../tools/nodeContent.ts';

/** The real packs, with this list in index.json. */
async function loadPacks(...packs: string[]): Promise<ContentRegistry> {
  const { registry, errors } = await loadContentFromDisk({
    fetchText: async (p) => (p === `${MODS_ROOT}index.json` ? JSON.stringify({ packs }) : readFile(p, 'utf8')),
  });
  expect(errors.map(formatError)).toEqual([]);
  return registry;
}
const values = (r: ContentRegistry) => new Map([...r.entries].map(([id, e]) => [id, e.value]));

describe('example mod (M11 AC)', () => {
  it('changes exactly one NPC, one act and one schedule', async () => {
    const base = values(await loadPacks('base'));
    const modded = values(await loadPacks('base', 'example-mod'));
    expect([...base.keys()].filter((id) => !modded.has(id))).toEqual([]);
    expect([...modded.keys()].filter((id) => !base.has(id)).sort()).toEqual(['audio/stage_midnight_moles', 'dialogue/fern.ink', 'npc/fern']);
    const changed = [...base.keys()].filter((id) => JSON.stringify(base.get(id)) !== JSON.stringify(modded.get(id)));
    expect(changed.sort()).toEqual(['act/molehill', 'name/acts.molehill', 'npc/gus']);
    // Inside the patched entries, only the patched fields differ.
    const act = base.get('act/molehill') as Act;
    expect(modded.get('act/molehill')).toEqual({ ...act, audio: 'stage_midnight_moles', bpm: 118 });
    const gus = modded.get('npc/gus') as Npc;
    expect(gus).toEqual({ ...(base.get('npc/gus') as Npc), schedule: gus.schedule });
  });

  it('is off in index.json, and loads the same way through ?mods=', async () => {
    expect((JSON.parse(await readFile(`${MODS_ROOT}index.json`, 'utf8')) as { packs: string[] }).packs).not.toContain('example-mod');
    const { registry, errors } = await loadContentFromDisk({ extraPacks: [`${MODS_ROOT}example-mod/`] });
    expect(errors.map(formatError)).toEqual([]);
    expect(values(registry)).toEqual(values(await loadPacks('base', 'example-mod')));
  });

  it('leaves everyone else where they are in the base game', async () => {
    const at = async (...packs: string[]) => {
      const sink = new LocalSink();
      const sim = createSimFromContent(await loadPacks(...packs), sink, { debug: true });
      sink.push({ type: 'jumpTime', seconds: parseFestivalTime('Sat 21:10') - sim.festivalTime });
      for (let i = 0; i < 30 * 60; i++) sim.tick(1 / 30);
      return new Map(sim.current.npcs.map((n) => [n.id, n]));
    };
    const [base, modded] = [await at('base'), await at('base', 'example-mod')];
    expect(modded.get('fern')).toMatchObject({ present: true, activity: 'wander' });
    expect(modded.get('gus')!.activity).toBe('wander');
    for (const [id, n] of base) if (id !== 'gus') expect(modded.get(id), id).toEqual(n);
  });
});
