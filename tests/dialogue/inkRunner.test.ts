import { describe, expect, it } from 'vitest';
import { InkRunner, tagCommands, type InkGameView } from '../../src/dialogue/inkRunner.ts';
import type { Command } from '../../src/sim/commands.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

const view = (over: Partial<InkGameView> = {}): InkGameView => ({
  questState: () => 'none', hasItem: () => false, flag: () => false, hour: () => 21, isNight: () => true, currentAct: () => 'Test Band', npcName: (id) => id,
  ...over,
});

describe('Ink tags → commands', () => {
  it('maps flag tags to setFlag, ignores speaker, defers quest/item tags, reports unknown ones', () => {
    expect(tagCommands('flag: met_sunny').commands).toEqual([{ type: 'setFlag', flag: 'met_sunny' }]);
    expect(tagCommands('speaker: sunny')).toEqual({ commands: [] });
    expect(tagCommands('quest: start lost_harmonica').later).toBe('quest: start lost_harmonica');
    expect(tagCommands('dance: now').unknown).toBe('dance: now');
  });
});

describe('Ink runner tags on choices (review 2)', () => {
  it.each([
    ['inside the brackets', '* [Pick # flag: a]\n    Ok.\n    -> END', 'a'],
    ['after the brackets', '* [Pick] # flag: b\n    Ok.\n    -> END', 'b'],
    ['without brackets', '* Pick # flag: c\n    -> END', 'c'],
  ])('a tag %s sets its flag exactly once', async (_name, choice, flag) => {
    const { compileInk } = await import('../../src/content/inkCompiler.ts');
    const r = compileInk(`=== start ===\nHi.\n${choice}\n`, 'base', 'dialogue/t.ink');
    expect(r.errors).toEqual([]);
    const cmds: Command[] = [];
    const ink = new InkRunner(r.json!, 'x', view(), (c) => cmds.push(c));
    ink.next();
    ink.choose(0);
    expect(cmds).toEqual([{ type: 'setFlag', flag }]);
  });
});

describe('Ink runner reads its own writes (review 6)', () => {
  it('a flag set earlier in the same run is visible at once, before the sim applies it', async () => {
    const { compileInk } = await import('../../src/content/inkCompiler.ts');
    const r = compileInk('=== start ===\nOk. # flag: x\n{flag("x"): yes|no}\n* [Again]\n{flag("x"): still yes|no}\n-> END\n', 'base', 'dialogue/t.ink');
    expect(r.errors).toEqual([]);
    const ink = new InkRunner(r.json!, 'x', view(), () => {});
    expect(ink.next().lines.map((l) => l.text)).toEqual(['Ok.', 'yes']);
    expect(ink.choose(0).lines.map((l) => l.text)).toEqual(['still yes']);
  });
});

describe('Ink runner on base content', () => {
  it("plays Sunny's conversation: lines with speakers, choices, reads externals, ends", async () => {
    const { registry } = await loadContentFromDisk();
    const json = registry.compiledDialogue.get('sunny.ink')!;
    const cmds: Command[] = [];
    const r = new InkRunner(json, 'sunny', view(), (c) => cmds.push(c));
    const first = r.next();
    expect(first.lines[0]).toEqual({ text: expect.stringContaining('kind eyes'), speaker: 'sunny' });
    expect(first.choices).toEqual(["Sure, what's up?", 'Maybe later.']);
    const second = r.choose(0);
    expect(second.lines.map((l) => l.text).join(' ')).toContain('harmonica');
    // is_night() is true, so the conditional line shows.
    expect(second.lines.map((l) => l.text).join(' ')).toContain('Hard to find anything');
    const end = r.choose(0);
    expect(end.ended).toBe(true);
    expect(r.deferred).toEqual(['quest: start lost_harmonica']);
    expect(r.unknownTags).toEqual([]);
  });

  it('every base dialogue runs on a second visit (flags set) at night and by day, between acts and during one', async () => {
    const { registry } = await loadContentFromDisk();
    for (const [file, json] of registry.compiledDialogue) {
      for (const night of [true, false]) for (const act of ['', 'Test Band']) {
        const step = new InkRunner(json, 'x', view({ flag: () => true, isNight: () => night, currentAct: () => act, hour: () => (night ? 2 : 14) }), () => {}).next();
        expect(step.lines.length, file).toBeGreaterThan(0);
        expect(step.lines.some((l) => /\{|\}/.test(l.text)), file).toBe(false);
      }
    }
  });

  it('every base dialogue runs through every first-level choice without unknown tags', async () => {
    const { registry } = await loadContentFromDisk();
    for (const [file, json] of registry.compiledDialogue) {
      const first = new InkRunner(json, 'x', view(), () => {}).next();
      for (let i = 0; i < first.choices.length; i++) {
        const r = new InkRunner(json, 'x', view(), () => {});
        r.next();
        let step = r.choose(i);
        for (let guard = 0; !step.ended && guard < 20; guard++) step = r.choose(0);
        expect(step.ended, `${file} choice ${i}`).toBe(true);
        expect(r.unknownTags, file).toEqual([]);
      }
    }
  });
});
