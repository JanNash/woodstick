import { describe, expect, it } from 'vitest';
import { creditGroups } from '../../src/app/credits.ts';
import { LICENSE_URLS, needsAttribution, type AudioEntry } from '../../src/content/schemas/audio.ts';
import { exampleMod, loadContentFromDisk } from '../../tools/nodeContent.ts';
import { basePack, load } from '../content/helpers.ts';

const MOD = `id: m
name: My Sounds
version: 0.1.0
game_version: ">=0.1 <0.2"
depends: [base]
files: { audio: [audio/audio.yaml] }
`;
const entry = (id: string, source: string) => `- { id: ${id}, category: sfx, files: { wav: ${id}.wav }, source: ${source} }\n`;
const withMod = (audio: string) => load(basePack({ 'index.json': '{ "packs": ["base", "m"] }', 'm/mod.yaml': MOD, 'm/audio/audio.yaml': audio }), { fileExists: undefined });

describe('credits (M11 AC)', () => {
  it('lists every CC-BY file of every pack with author, title, link and licence', async () => {
    const owl = '{ title: Owl, author: Ann, url: "https://example.org/owl", license: CC-BY-4.0, modified: "trimmed, mono" }';
    const { registry, messages } = await withMod(entry('owl', owl) + entry('owl_again', owl) + entry('bell', '{ title: Bell, author: Bo, url: "https://example.org/bell", license: CC-BY-3.0 }') + entry('hum', '{ title: Hum, author: Woodstick, license: CC0-1.0, generated: true }'));
    expect(messages).toEqual([]);
    const groups = creditGroups(registry);
    expect(groups.map((g) => g.pack)).toEqual(['Base', 'My Sounds']);
    expect(groups[1]).toEqual({
      pack: 'My Sounds',
      generated: 1,
      credits: [
        { title: 'Owl', author: 'Ann', url: 'https://example.org/owl', license: 'CC-BY-4.0', licenseUrl: LICENSE_URLS['CC-BY-4.0'], modified: 'trimmed, mono' },
        { title: 'Bell', author: 'Bo', url: 'https://example.org/bell', license: 'CC-BY-3.0', licenseUrl: LICENSE_URLS['CC-BY-3.0'], modified: undefined },
      ],
    });
    const listed = groups.flatMap((g) => g.credits);
    for (const { source } of registry.values<AudioEntry>('audio')) {
      if (needsAttribution(source.license)) expect(listed).toContainEqual(expect.objectContaining({ title: source.title, author: source.author, url: source.url, license: source.license }));
    }
  });

  it('accounts for every sound of the real packs', async () => {
    const { registry } = await loadContentFromDisk({ extraPacks: await exampleMod() });
    const groups = creditGroups(registry);
    expect(groups.map((g) => g.pack)).toEqual(['Woodstick base game', 'More Folks']);
    expect(groups.reduce((n, g) => n + g.generated, 0)).toBe(registry.audio.filter((a) => a.source.generated).length);
  });

  it('takes only web addresses as links', async () => {
    const { messages } = await withMod(entry('x', '{ title: X, author: X, url: "javascript:alert(1)", license: CC-BY-4.0 }'));
    expect(messages).toContain('m/audio/audio.yaml: 0.source.url: Expected a web address (https://…)');
  });
});
