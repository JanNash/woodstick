import { describe, expect, it } from 'vitest';
import { InkRunner, type InkGameView } from '../../src/dialogue/inkRunner.ts';
import { toastFor } from '../../src/app/questToasts.ts';
import { createSimFromContent, evaluate, LocalSink, questState, type Command, type ConditionView, type SimEvent } from '../../src/sim/index.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';
import { parseFestivalTime } from '../../src/content/time.ts';
import { inkWrites } from '../../src/content/inkTags.ts';
import { basePack, load } from '../content/helpers.ts';

const DT = 1 / 30;

const cond = (over: Partial<ConditionView> = {}): ConditionView => ({
  flags: ['a'], items: ['harp'], questState: (id) => (id === 'q' ? 'active' : 'not_started'), time: parseFestivalTime('Sat 20:00'), stage: { phase: 'act', act: 'act_a', prev: null }, ...over,
});

describe('conditions', () => {
  it.each([
    [{ flag: 'a' }, true],
    [{ flag: 'b' }, false],
    [{ has_item: 'harp' }, true],
    [{ has_item: 'kazoo' }, false],
    [{ quest_state: { q: 'active' } }, true],
    [{ quest_state: { other: 'not_started' } }, true],
    [{ quest_state: { q: 'done' } }, false],
    [{ time_between: ['Sat 20:00', 'Sat 21:00'] }, true],
    [{ time_between: ['Sat 19:00', 'Sat 20:00'] }, false],
    [{ act_playing: 'act_a' }, true],
    [{ not: { flag: 'a' } }, false],
    [{ all: [{ flag: 'a' }, { flag: 'b' }] }, false],
    [{ any: [{ flag: 'a' }, { flag: 'b' }] }, true],
  ] as const)('%j is %s', (c, want) => expect(evaluate(c as never, cond())).toBe(want));

  it('act_playing is false during the changeover to that act', () => {
    expect(evaluate({ act_playing: 'act_a' }, cond({ stage: { phase: 'changeover', act: 'act_a', prev: null } }))).toBe(false);
  });
});

async function play(extraInk = '') {
  const { registry, errors } = await loadContentFromDisk();
  expect(errors).toEqual([]);
  const ink = registry.get<string>('dialogue/sunny.ink')!;
  ink.value += extraInk;
  const sink = new LocalSink();
  const sim = createSimFromContent(registry, sink, { debug: true });
  const events: SimEvent[] = [];
  const step = (n = 1) => { for (let i = 0; i < n; i++) { sim.tick(DT); events.push(...sim.events.drain()); } };
  const send = (c: Command) => { sink.push(c); step(); return events.filter((e) => e.type === 'ack').at(-1); };
  const goTo = (x: number, z: number) => send({ type: 'teleport', x, z, yaw: 0 });
  const view: InkGameView = {
    questState: (id) => questState(sim.current.quests, id), hasItem: (id) => sim.current.items.includes(id), flag: (id) => sim.current.flags.includes(id),
    hour: () => 21, isNight: () => true, currentAct: () => 'Test Band', npcName: (id) => id,
  };
  /** Talk to Sunny, taking the choices with these texts. Returns the first line. */
  const talk = (...choices: string[]): string => {
    const n = sim.current.npcs.find((x) => x.id === 'sunny')!;
    goTo(n.pos.x + 1.5, n.pos.z + 1.5);
    send({ type: 'interact', target: 'sunny' });
    expect(sim.current.player.talkingTo).toBe('sunny');
    const ink = new InkRunner(registry.compiledDialogue.get('sunny.ink')!, 'sunny', view, (c) => void sink.push(c));
    let s = ink.next();
    const first = s.lines[0]!.text;
    for (const c of choices) {
      const i = s.choices.indexOf(c);
      expect(i, `${c} in ${s.choices.join(' | ')}`).toBeGreaterThanOrEqual(0);
      s = ink.choose(i);
      step();
    }
    expect(s.ended).toBe(true);
    send({ type: 'endDialogue' });
    return first;
  };
  step();
  return { registry, sim, sink, events, step, send, goTo, talk };
}

describe('the lost harmonica (M9 AC)', () => {
  it('plays from start to finish with the real content', async () => {
    const g = await play();
    const { sim } = g;
    expect(sim.current.pickups).toEqual([]);

    // Saying no first doesn't lose the quest.
    g.talk('Maybe later.', 'Peace, Sunny.');
    g.talk('What did you want to ask me?', "I'll keep an eye out.", 'So are you, Sunny.');
    expect(sim.current.quests).toEqual({ lost_harmonica: { state: 'active', objective: 0 } });
    expect(g.talk("I'll keep looking.")).toContain('Any luck?');

    const [harp] = sim.current.pickups;
    expect(harp).toMatchObject({ id: 'harmonica_pickup', item: 'harmonica' });
    expect(g.send({ type: 'pickUp', spawn: 'harmonica_pickup' })).toMatchObject({ ack: { status: 'rejected', reason: 'too far' } });
    g.goTo(harp!.pos.x + 1, harp!.pos.z + 1);
    expect(g.send({ type: 'pickUp', spawn: 'harmonica_pickup' })).toMatchObject({ ack: { status: 'applied' } });
    expect(sim.current).toMatchObject({ items: ['harmonica'], pickups: [], quests: { lost_harmonica: { objective: 1 } } });
    expect(g.send({ type: 'pickUp', spawn: 'harmonica_pickup' })).toMatchObject({ ack: { status: 'rejected', reason: 'nothing there' } });

    g.talk('Hold out the harmonica.', 'Play one for me.');
    expect(sim.current).toMatchObject({ items: [], pickups: [], quests: { lost_harmonica: { state: 'done' } } });
    expect(sim.current.flags).toEqual(['harmonica_returned', 'met_sunny', 'sunny_friend']);
    expect(g.talk('Good to see you, Sunny.')).toContain("it's my hero");

    const toasts = g.events.flatMap((e) => toastFor(e, g.registry) ?? []);
    expect(toasts).toEqual([
      { title: 'Quest started: The Lost Harp', text: "Find Sunny's harmonica near the tents." },
      { title: 'Picked up: Harmonica' },
      { title: 'The Lost Harp', text: 'Bring the harmonica back to Sunny.' },
      { title: 'Handed over: Harmonica' },
      { title: 'Quest done: The Lost Harp' },
    ]);
  });

  it('the harmonica lies where the player can reach it, inside the camp', async () => {
    const g = await play();
    g.talk("Sure, what's up?", "I'll keep an eye out.", 'So are you, Sunny.');
    const p = g.sim.current.pickups[0]!.pos;
    g.goTo(p.x, p.z);
    const me = g.sim.current.player.pos;
    expect(Math.hypot(me.x - p.x, me.z - p.z)).toBeLessThan(0.01); // no collider pushes the player off
    expect(p.y).toBeCloseTo(me.y, 5);
  });

  it('story commands need a conversation and known ids; repeats change nothing', async () => {
    const g = await play('\n=== extra ===\nHere. # give: harmonica\n-> END\n');
    const cmds: Command[] = [{ type: 'startQuest', quest: 'lost_harmonica' }, { type: 'giveItem', item: 'harmonica' }, { type: 'takeItem', item: 'harmonica' }];
    for (const c of cmds) expect(g.send(c)).toMatchObject({ ack: { reason: 'not talking' } });
    const n = g.sim.current.npcs.find((x) => x.id === 'sunny')!;
    g.goTo(n.pos.x + 1.5, n.pos.z + 1.5);
    g.send({ type: 'interact', target: 'sunny' });
    expect(g.send({ type: 'startQuest', quest: 'constructor' })).toMatchObject({ ack: { reason: 'unknown quest' } });
    expect(g.send({ type: 'giveItem', item: 'kazoo' })).toMatchObject({ ack: { reason: 'unknown item' } });
    expect(g.send({ type: 'takeItem', item: 'harmonica' })).toMatchObject({ ack: { reason: 'not carried' } });
    g.send({ type: 'giveItem', item: 'harmonica' });
    g.send({ type: 'giveItem', item: 'harmonica' });
    expect(g.sim.current.items).toEqual(['harmonica']);
    expect(g.events.filter((e) => e.type === 'itemGained')).toHaveLength(1);
    // Already carrying it: the first objective is done as soon as the quest starts.
    g.send({ type: 'startQuest', quest: 'lost_harmonica' });
    expect(g.sim.current.quests.lost_harmonica).toEqual({ state: 'active', objective: 1 });
    expect(g.send({ type: 'startQuest', quest: 'lost_harmonica' })).toMatchObject({ ack: { reason: 'already started' } });
  });
});

describe('what a dialogue may write (M11)', () => {
  it('reads every tag of a file, but not comments or escaped #', () => {
    const w = inkWrites('=== start ===\nHi # flag: a # give: harp\n* [Bye # take: kazoo] # quest: start q\n// # flag: no\n\\# flag: neither\n-> END\n');
    expect(w).toEqual({ flags: new Set(['a']), quests: new Set(['q']), gives: new Set(['harp']), takes: new Set(['kazoo']) });
  });

  it('an NPC can\'t set flags, start quests or move items that only another file names', async () => {
    const g = await play();
    const talkTo = (id: string) => {
      const n = g.sim.current.npcs.find((x) => x.id === id)!;
      g.goTo(n.pos.x + 1.5, n.pos.z + 1.5);
      g.send({ type: 'interact', target: id });
      expect(g.sim.current.player.talkingTo).toBe(id);
    };
    const refused = { ack: { reason: 'not in this dialogue' } };
    talkTo('marlow');
    for (const c of [{ type: 'setFlag', flag: 'met_sunny' }, { type: 'startQuest', quest: 'lost_harmonica' }, { type: 'giveItem', item: 'harmonica' }, { type: 'takeItem', item: 'harmonica' }] as Command[]) expect(g.send(c)).toMatchObject(refused);
    expect(g.send({ type: 'setFlag', flag: 'met_marlow' })).toMatchObject({ ack: { status: 'applied' } });
    g.send({ type: 'endDialogue' });
    talkTo('sunny');
    expect(g.send({ type: 'giveItem', item: 'harmonica' })).toMatchObject(refused); // Sunny only takes it
    expect(g.send({ type: 'startQuest', quest: 'lost_harmonica' })).toMatchObject({ ack: { status: 'applied' } });
    expect(g.sim.current).toMatchObject({ flags: ['met_marlow'], items: [] });
  });
});

describe('quest content checks', () => {
  it('names the file and line of unknown ids and misspelt states in dialogue', async () => {
    const { messages } = await load(basePack({
      'base/dialogue/sunny.ink': '=== start ===\nHi. # quest: start lost\nOk. # give: kazoo # quest: finish q\n{ quest_state("q") == "actve": x }\n{ has_item("spoon"): y }\nZ # speaker: bob\n{ "dnoe" == quest_state("q"): z }\n-> END\n',
    }));
    expect(messages).toEqual(expect.arrayContaining([
      'base/dialogue/sunny.ink:2: Unknown quest "lost"',
      'base/dialogue/sunny.ink:3: Unknown item "kazoo"',
      'base/dialogue/sunny.ink:3: Ink: quest tag "finish q" must be "start <quest id>"',
      'base/dialogue/sunny.ink:4: Ink: unknown quest state "actve" (not_started, active, done, failed)',
      'base/dialogue/sunny.ink:5: Unknown item "spoon"',
      'base/dialogue/sunny.ink:6: Unknown NPC "bob"',
      'base/dialogue/sunny.ink:7: Ink: unknown quest state "dnoe" (not_started, active, done, failed)',
    ]));
  });

  it('a spawn outside the region is an error', async () => {
    const files = basePack();
    files['base/quests/q.yaml'] = files['base/quests/q.yaml']!.replace('at: { x: 1, z: 1 }', 'at: { x: 500, z: 1 }');
    expect((await load(files)).messages).toContain('base/quests/q.yaml: spawns.0.at: Outside the bounds of region hill');
  });
});
