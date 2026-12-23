import { describe, expect, it } from 'vitest';
import { SaveStore, SAVE_FORMAT, saveKey } from '../../src/app/saves.ts';
import { createSimFromContent, LocalSink, type Command, type SimSave } from '../../src/sim/index.ts';
import { parseFestivalTime } from '../../src/content/time.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

const DT = 1 / 30;
const { registry } = await loadContentFromDisk();
const packs = [{ id: 'base', version: '0.1.0' }];

function world() {
  const sink = new LocalSink();
  const sim = createSimFromContent(registry, sink, { debug: true });
  const run = (n: number, ...cmds: Command[]) => {
    for (const c of cmds) sink.push(c);
    for (let i = 0; i < n; i++) sim.tick(DT);
  };
  return { sim, run };
}

const memory = (text?: string) => {
  const m = new Map<string, string>(text === undefined ? [] : [[saveKey(packs), text]]);
  return { m, writes: 0, getItem(k: string) { return m.get(k) ?? null; }, setItem(k: string, v: string) { this.writes++; m.set(k, v); } };
};

/** Through the store, so JSON is part of every test. */
function reload(state: SimSave): SimSave {
  const store = memory();
  new SaveStore(store, packs).write(state);
  const r = new SaveStore(store, packs).load();
  if (r.kind !== 'ok') throw new Error(`not loaded: ${r.kind}`);
  return r.state;
}

/** Met Sunny, started the quest, picked the harmonica up, walked on. */
function played() {
  const w = world();
  w.run(5);
  const n = w.sim.current.npcs.find((x) => x.id === 'sunny')!;
  w.run(1, { type: 'teleport', x: n.pos.x + 1.5, z: n.pos.z + 1.5, yaw: 0 }, { type: 'interact', target: 'sunny' }, { type: 'setFlag', flag: 'met_sunny' }, { type: 'startQuest', quest: 'lost_harmonica' }, { type: 'endDialogue' });
  const p = w.sim.current.pickups[0]!.pos;
  w.run(1, { type: 'teleport', x: p.x + 1, z: p.z + 1, yaw: 0 }, { type: 'pickUp', spawn: 'harmonica_pickup' });
  w.run(90, { type: 'move', forward: 1, right: 0, sprint: false, yaw: 1.2, pitch: -0.3 });
  return w;
}

describe('saving (M9b)', () => {
  it('brings back place, view, time, flags, quest and items, and the item is not there twice', () => {
    const a = played();
    const b = world();
    expect(b.sim.restore(reload(a.sim.save()))).toBeNull();
    expect(b.sim.current).toEqual(a.sim.current);
    expect(b.sim.previous).toBe(b.sim.current);
    expect(b.sim.current).toMatchObject({ flags: ['met_sunny'], items: ['harmonica'], pickups: [], quests: { lost_harmonica: { state: 'active', objective: 1 } }, player: { yaw: 1.2, pitch: -0.3 } });
    expect(b.sim.events.drain()).toEqual([]);
  });

  it.each([['Sat 19:30', 1], ['Sat 11:00', 12], ['Sun 01:50', 60]] as const)('from %s at %ix, a restored sim runs on exactly like one that never stopped', (from, scale) => {
    const a = played();
    a.run(300, { type: 'jumpTime', seconds: parseFestivalTime(from) - a.sim.festivalTime }, { type: 'setTimeScale', scale, rampSeconds: 20 });
    const b = world();
    expect(b.sim.restore(reload(a.sim.save()))).toBeNull();
    a.sim.events.drain();
    for (let i = 0; i < 3000; i++) {
      const cmds: Command[] = i % 40 === 0 ? [{ type: 'move', forward: 1, right: (i / 40) % 3 - 1, sprint: i % 80 === 0, yaw: i / 300, pitch: 0 }] : [];
      a.run(1, ...cmds);
      b.run(1, ...cmds);
    }
    expect(b.sim.current).toEqual(a.sim.current);
    expect(b.sim.rng.nextU32()).toBe(a.sim.rng.nextU32());
    const story = (w: typeof a) => w.sim.events.drain().filter((e) => e.type !== 'ack');
    expect(story(b)).toEqual(story(a));
  });

  it('continues at the exact place in the random stream', () => {
    const a = world(), b = world();
    for (let i = 0; i < 7; i++) a.sim.rng.next();
    b.sim.restore(reload(a.sim.save()));
    expect([b.sim.rng.next(), b.sim.rng.next()]).toEqual([a.sim.rng.next(), a.sim.rng.next()]);
  });

  it('shares nothing with the running sim, and a new game is the state from the start', () => {
    const w = world();
    const fresh = w.sim.save();
    const start = structuredClone(w.sim.current);
    const text = JSON.stringify(fresh);
    w.run(200, { type: 'move', forward: 1, right: 0, sprint: true, yaw: 0, pitch: 0 }, { type: 'jumpTime', seconds: 7200 });
    expect(JSON.stringify(fresh)).toBe(text);
    expect(w.sim.restore(fresh)).toBeNull();
    expect(w.sim.current).toEqual(start);
    w.run(100);
    expect(JSON.stringify(fresh)).toBe(text);
  });

  it('an open conversation and flying end; you stand on the ground', () => {
    const w = world();
    w.run(2);
    const n = w.sim.current.npcs.find((x) => x.id === 'sunny')!;
    w.run(2, { type: 'teleport', x: n.pos.x + 1.5, z: n.pos.z + 1.5, yaw: 0 }, { type: 'interact', target: 'sunny' });
    expect(w.sim.current.player.talkingTo).toBe('sunny');
    const b = world();
    b.sim.restore(reload(w.sim.save()));
    expect(b.sim.current.player.talkingTo).toBeNull();
    expect(b.sim.current.npcs.some((x) => x.talking)).toBe(false);

    w.run(60, { type: 'endDialogue' }, { type: 'debugFly', on: true }, { type: 'move', forward: 0, right: 0, sprint: false, yaw: 0, pitch: 0, up: 1 });
    const { pos } = w.sim.save().player;
    expect(w.sim.current.player.pos.y - pos.y).toBeGreaterThan(5);
    expect(pos.y).toBe(w.sim.world.terrain.heightAt(pos.x, pos.z));
  });

  it('refuses a state that does not fit the world and changes nothing', () => {
    const w = world();
    const good = played().sim.save();
    const before = w.sim.current;
    const bad: [Partial<SimSave>, string][] = [
      [{ quests: { gone: { state: 'active', objective: 0, objectives: [] } } }, 'unknown quest gone'],
      [{ quests: { lost_harmonica: { state: 'active', objective: 2, objectives: ['find', 'return'] } } }, 'no objective 2'],
      [{ quests: { lost_harmonica: { state: 'active', objective: 1, objectives: ['return', 'find'] } } }, 'lost_harmonica has other objectives'],
      [{ pickedUp: ['old_pickup'] }, 'unknown spawn old_pickup'],
      [{ items: ['kazoo'] }, 'unknown item kazoo'],
      [{ npcs: good.npcs.slice(1) }, 'other NPCs'],
      [{ clock: { ...good.clock, scale1: 1e9 } }, 'invalid clock'],
    ];
    for (const [over, reason] of bad) expect(w.sim.restore({ ...good, ...over })).toContain(reason);
    expect(w.sim.current).toBe(before);
    expect(w.sim.save()).toEqual(world().sim.save());
  });
});

describe('the save store', () => {
  const state = world().sim.save();
  const load = (text: string, p = packs) => new SaveStore(memory(text), p).load();
  const file = (over: object = {}) => JSON.stringify({ format: SAVE_FORMAT, packs, state, ...over });

  it('has none at first, and reads what it wrote', () => {
    expect(new SaveStore(memory(), packs).load()).toEqual({ kind: 'none' });
    expect(load(file())).toMatchObject({ kind: 'ok' });
  });

  it.each([
    ['not JSON', '{"format":1,', 'damaged'],
    ['null', 'null', 'damaged'],
    ['no state', file({ state: undefined }), 'damaged'],
    ['a wrong type', file({ state: { ...state, tick: 'x' } }), 'damaged'],
    ['a missing field', file({ state: { ...state, player: {} } }), 'damaged'],
    ['another format', file({ format: SAVE_FORMAT + 1, state: 'anything' }), 'another version'],
    ['another pack version', file({ packs: [{ id: 'base', version: '9.0.0' }] }), 'another version'],
    ['packs that differ from its key', file({ packs: [...packs, { id: 'mod', version: '1.0.0' }] }), 'damaged'],
  ])('%s is unfit, with a message', (_name, text, message) => {
    expect(load(text)).toEqual({ kind: 'unfit', message: expect.stringContaining(message) });
  });

  it('each set of packs has its own save', () => {
    const store = memory();
    const modded = [...packs, { id: 'mod', version: '1.0.0' }];
    new SaveStore(store, packs).write(state);
    expect(new SaveStore(store, modded).load()).toEqual({ kind: 'none' });
    new SaveStore(store, modded).write({ ...state, flags: ['modded'] });
    expect(new SaveStore(store, packs).load()).toMatchObject({ kind: 'ok', state: { flags: [] } });
    expect(new SaveStore(store, modded).load()).toMatchObject({ kind: 'ok', state: { flags: ['modded'] } });
    expect([...store.m.keys()]).toEqual(['woodstick.save', 'woodstick.save:base,mod']);
  });

  it('writes only when something changed, so an old paused tab does not overwrite a newer game', () => {
    const store = memory();
    const s = new SaveStore(store, packs);
    s.write(state);
    s.write({ ...state, tick: state.tick + 500 });
    expect(store.writes).toBe(1);
    s.write({ ...state, items: ['harmonica'] });
    expect(store.writes).toBe(2);
  });

  it('survives a full or blocked storage', () => {
    const s = new SaveStore({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } }, packs);
    expect(s.load().kind).toBe('unfit');
    expect(() => s.write(state)).not.toThrow();
  });
});
