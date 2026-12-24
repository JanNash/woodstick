import { describe, expect, it } from 'vitest';
import { InkRunner, tagCommands, type InkGameView } from '../../src/dialogue/inkRunner.ts';
import type { Command } from '../../src/sim/commands.ts';
import { exampleMod, loadContentFromDisk } from '../../tools/nodeContent.ts';

const view = (over: Partial<InkGameView> = {}): InkGameView => ({
  questState: () => 'not_started', hasItem: () => false, flag: () => false, hour: () => 21, isNight: () => true, currentAct: () => 'Test Band', npcName: (id) => id,
  ...over,
});

describe('Ink tags → commands', () => {
  it('maps flag tags to setFlag, ignores speaker, maps quest and item tags, reports unknown ones', () => {
    expect(tagCommands('flag: met_sunny').commands).toEqual([{ type: 'setFlag', flag: 'met_sunny' }]);
    expect(tagCommands('speaker: sunny')).toEqual({ commands: [] });
    expect(tagCommands('quest: start lost_harmonica').commands).toEqual([{ type: 'startQuest', quest: 'lost_harmonica' }]);
    expect(tagCommands('give: harmonica').commands).toEqual([{ type: 'giveItem', item: 'harmonica' }]);
    expect(tagCommands('take: harmonica').commands).toEqual([{ type: 'takeItem', item: 'harmonica' }]);
    expect(tagCommands('quest: finish lost_harmonica').unknown).toBe('quest: finish lost_harmonica');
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
    const nice = r.choose(0);
    expect(nice.lines.map((l) => l.text)).toEqual(["You're beautiful, you know that?"]);
    expect(nice.choices).toEqual(['So are you, Sunny.']);
    const end = r.choose(0);
    expect(end).toEqual({ lines: [], choices: [], ended: true });
    expect(cmds).toEqual([{ type: 'startQuest', quest: 'lost_harmonica' }, { type: 'setFlag', flag: 'met_sunny' }]);
    expect(r.unknownTags).toEqual([]);
  });

  it('the story sees the quests it starts and the items it moves at once', async () => {
    const { compileInk } = await import('../../src/content/inkCompiler.ts');
    const c = compileInk('=== start ===\nA. # quest: start q # give: harp\n{quest_state("q")} {has_item("harp")}\nB. # take: harp\n{has_item("harp")}\n-> END\n', 'base', 'dialogue/t.ink');
    expect(c.errors).toEqual([]);
    const step = new InkRunner(c.json!, 'x', view(), () => {}).next();
    expect(step.lines.map((l) => l.text)).toEqual(['A.', 'active true', 'B.', 'false']);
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

  it('every first visit to every base NPC is remembered on the next one (V18)', async () => {
    const { registry } = await loadContentFromDisk({ extraPacks: await exampleMod() });
    for (const [file, json] of registry.compiledDialogue) {
      const first = new InkRunner(json, 'x', view({}), () => {}).next().lines[0]?.text;
      const walk = (path: number[]): void => {
        const set = new Set<string>();
        const r = new InkRunner(json, 'x', view({}), (c) => { if (c.type === 'setFlag') set.add(c.flag); });
        let step = r.next();
        for (const i of path) step = r.choose(i);
        if (!step.ended) return step.choices.forEach((_c, i) => walk([...path, i]));
        const again = new InkRunner(json, 'x', view({ flag: (f: string) => set.has(f) }), () => {}).next().lines[0]?.text;
        expect(again, `${file} via [${path}]: not remembered`).not.toBe(first);
      };
      walk([]);
    }
  });

  it('every path through every base dialogue ends with the player saying goodbye (owner request)', async () => {
    const { registry } = await loadContentFromDisk({ extraPacks: await exampleMod() });
    // Every combination of game state the base dialogues branch on.
    const views: InkGameView[] = [];
    for (const flag of [false, true]) for (const quest of ['not_started', 'active', 'done']) for (const item of [false, true]) for (const night of [false, true]) {
      views.push(view({ flag: () => flag, questState: () => quest, hasItem: () => item, isNight: () => night, hour: () => (night ? 2 : 14) }));
    }
    for (const [file, json] of registry.compiledDialogue) {
      let endings = 0;
      for (const v of views) {
        // Depth-first over every choice sequence.
        const walk = (path: number[]): void => {
          const r = new InkRunner(json, 'x', v, () => {});
          let step = r.next();
          for (const i of path) step = r.choose(i);
          expect(r.unknownTags, file).toEqual([]);
          if (step.ended) {
            endings++;
            // The last word is the player's: the step after their final reply has no NPC lines.
            expect(path.length, `${file}: ends without a reply`).toBeGreaterThan(0);
            expect(step.lines, `${file} via [${path}]: NPC speaks last`).toEqual([]);
            return;
          }
          expect(path.length, `${file}: too deep`).toBeLessThan(12);
          step.choices.forEach((_c, i) => walk([...path, i]));
        };
        walk([]);
      }
      expect(endings, file).toBeGreaterThan(0);
    }
  });
});
