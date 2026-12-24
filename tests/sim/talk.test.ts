import { describe, expect, it } from 'vitest';
import { INTERACT_RANGE, LocalSink, Sim, type SimEvent, type SimWorldDef } from '../../src/sim/index.ts';

const DT = 1 / 30;
const writes = { flags: new Set(['met_sunny', 'harmonica_returned', 'said_bye']), quests: new Set<string>(), gives: new Set<string>(), takes: new Set<string>() };
const world = (talkable = true): SimWorldDef => ({
  terrain: { heightAt: () => 0, mudAt: () => 0 },
  colliders: [],
  bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
  movement: { walkSpeed: 1.4, sprintSpeed: 3.5 },
  playerRadius: 0.3,
  npcs: [
    { id: 'sunny', dialogue: talkable ? writes : undefined, schedule: [{ from: 0, to: 1000, activity: 'wander', area: 'field' }, { from: 1000, to: 2000, activity: 'sleep', place: 'tent' }] },
    { id: 'mute', schedule: [{ from: 0, to: 2000, activity: 'wander', area: 'field' }] },
  ],
  places: new Map([['tent', { id: 'tent', x: 0, z: -30, radius: 1, rot: 0, w: 2, d: 2 }]]),
  areas: new Map([['field', { id: 'field', x: 0, z: -2, radius: 0.1 }]]),
});

function setup(talkable = true) {
  const sink = new LocalSink();
  const sim = new Sim({ seed: 1, spawn: { x: 0, y: 0, z: 0 }, world: world(talkable), debug: true }, sink);
  const events: SimEvent[] = [];
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      sim.tick(DT);
      events.push(...sim.events.drain());
    }
  };
  step();
  return { sim, sink, events, step };
}
const acks = (events: SimEvent[]) => events.flatMap((e) => (e.type === 'ack' ? [e.ack] : []));

describe('talking (M8)', () => {
  it('interact starts a conversation: the player stops and the NPC holds still facing them', () => {
    const { sim, sink, events, step } = setup();
    sink.push({ type: 'move', forward: 1, right: 0, sprint: false, yaw: 0, pitch: 0 });
    sink.push({ type: 'interact', target: 'sunny' });
    step();
    expect(sim.current.player.talkingTo).toBe('sunny');
    expect(events).toContainEqual({ type: 'dialogueStarted', npc: 'sunny' });
    const before = { ...sim.current.player.pos };
    sink.push({ type: 'move', forward: 1, right: 0, sprint: true, yaw: 0, pitch: 0 });
    step(30);
    expect(sim.current.player.pos).toEqual(before);
    const n = sim.current.npcs.find((x) => x.id === 'sunny')!;
    expect(n.talking).toBe(true);
    expect(n.moving).toBe(false);
    // Facing the player: forward (−sin yaw, −cos yaw) points from the NPC at the player.
    const fx = -Math.sin(n.yaw), fz = -Math.cos(n.yaw);
    const dx = before.x - n.pos.x, dz = before.z - n.pos.z;
    expect((fx * dx + fz * dz) / Math.hypot(dx, dz)).toBeCloseTo(1, 5);
  });

  it('endDialogue lets the player walk again and frees the NPC', () => {
    const { sim, sink, events, step } = setup();
    sink.push({ type: 'interact', target: 'sunny' });
    step();
    sink.push({ type: 'endDialogue' });
    step();
    expect(sim.current.player.talkingTo).toBeNull();
    expect(events).toContainEqual({ type: 'dialogueEnded', npc: 'sunny' });
    sink.push({ type: 'move', forward: 0, right: 1, sprint: false, yaw: 0, pitch: 0 });
    step(30);
    expect(sim.current.player.pos.x).toBeGreaterThan(1);
    expect(sim.current.npcs.find((x) => x.id === 'sunny')!.talking).toBe(false);
  });

  it('rejects targets without dialogue, too far away, asleep, or a second conversation', () => {
    const { sim, sink, events, step } = setup();
    sink.push({ type: 'interact', target: 'mute' });
    sink.push({ type: 'interact', target: 'nobody' });
    step();
    expect(acks(events).filter((a) => a.status === 'rejected').map((a) => a.status === 'rejected' && a.reason)).toEqual(['nothing to say', 'unknown target']);
    sink.push({ type: 'teleport', x: 0, z: INTERACT_RANGE + 3, yaw: 0 });
    sink.push({ type: 'interact', target: 'sunny' });
    step();
    expect(sim.current.player.talkingTo).toBeNull();
    sink.push({ type: 'teleport', x: 0, z: 0, yaw: 0 });
    sink.push({ type: 'interact', target: 'sunny' });
    sink.push({ type: 'interact', target: 'sunny' });
    step();
    expect(acks(events).at(-1)).toMatchObject({ status: 'rejected', reason: 'already talking' });
    sink.push({ type: 'endDialogue' });
    sink.push({ type: 'jumpTime', seconds: 1100 });
    sink.push({ type: 'teleport', x: 0, z: -28, yaw: 0 });
    step();
    sink.push({ type: 'interact', target: 'sunny' });
    step();
    expect(acks(events).at(-1)).toMatchObject({ status: 'rejected', reason: 'not available' });
  });

  it('ends by itself when the player is taken away (teleport) or the NPC leaves', () => {
    const { sim, sink, events, step } = setup();
    sink.push({ type: 'interact', target: 'sunny' });
    step();
    sink.push({ type: 'teleport', x: 30, z: 30, yaw: 0 });
    step();
    expect(sim.current.player.talkingTo).toBeNull();
    expect(events.filter((e) => e.type === 'dialogueEnded')).toHaveLength(1);
  });

  it('dialogue flags are stored once, sorted, and validated, only during a conversation', () => {
    const { sim, sink, events, step } = setup();
    sink.push({ type: 'setFlag', flag: 'early' });
    step();
    expect(acks(events).at(-1)).toMatchObject({ status: 'rejected', reason: 'not talking' });
    sink.push({ type: 'interact', target: 'sunny' });
    sink.push({ type: 'setFlag', flag: 'met_sunny' });
    sink.push({ type: 'setFlag', flag: 'harmonica_returned' });
    sink.push({ type: 'setFlag', flag: 'met_sunny' });
    sink.push({ type: 'setFlag', flag: 'Bad Flag!' });
    step();
    expect(sim.current.flags).toEqual(['harmonica_returned', 'met_sunny']);
    expect(acks(events).at(-1)).toMatchObject({ status: 'rejected', reason: 'invalid flag' });
    sink.push({ type: 'setFlag', flag: 'met_marlow' });
    step();
    expect(acks(events).at(-1)).toMatchObject({ status: 'rejected', reason: 'not in this dialogue' });
    expect(sim.current.flags).not.toContain('met_marlow');
    // A flag sent just before leaving still lands (commands apply in order).
    sink.push({ type: 'setFlag', flag: 'said_bye' });
    sink.push({ type: 'endDialogue' });
    step();
    expect(sim.current.flags).toContain('said_bye');
  });
});

describe('M8 AC: a new NPC with a dialogue file is talkable with no code changes', () => {
  it('npcs/rainbow.yaml + dialogue/rainbow.ink (listed in mod.yaml) on the real base pack', async () => {
    const { loadContentFromDisk, MODS_ROOT } = await import('../../tools/nodeContent.ts');
    const { createSimFromContent } = await import('../../src/sim/index.ts');
    const { InkRunner } = await import('../../src/dialogue/inkRunner.ts');
    const { readFile } = await import('node:fs/promises');
    const extra: Record<string, string> = {
      'base/npcs/rainbow.yaml': `id: rainbow
name: Rainbow
look: { height: 1.6, build: 0.25, hair: long, tint: "#d98fd0", prop: none }
dialogue: rainbow.ink
schedule:
  - { from: "Sat 12:00", to: "Sun 06:00", activity: wander, area: hillside }
`,
      'base/dialogue/rainbow.ink': `=== start ===
Far out. Have you seen the sky tonight? # speaker: rainbow
* [It's beautiful.]
    Groovy. # flag: met_rainbow
    -> END
`,
    };
    const { registry, errors } = await loadContentFromDisk({
      fetchText: async (p: string) => {
        const rel = p.slice(MODS_ROOT.length);
        if (extra[rel] !== undefined) return extra[rel];
        const text = await readFile(p, 'utf8');
        return rel === 'base/mod.yaml' ? text.replace('npcs: [', 'npcs: [npcs/rainbow.yaml, ').replace('dialogue: [', 'dialogue: [dialogue/rainbow.ink, ') : text;
      },
    });
    expect(errors).toEqual([]);
    const sink = new LocalSink();
    const sim = createSimFromContent(registry, sink, { debug: true });
    sink.push({ type: 'jumpTime', seconds: 86400 + 21 * 3600 - sim.festivalTime });
    sim.tick(DT);
    const r = sim.current.npcs.find((n) => n.id === 'rainbow')!;
    expect(r.present).toBe(true);
    sink.push({ type: 'teleport', x: r.pos.x, z: r.pos.z + 1.5, yaw: 0 });
    sink.push({ type: 'interact', target: 'rainbow' });
    sim.tick(DT);
    expect(sim.current.player.talkingTo).toBe('rainbow');
    const cmds: unknown[] = [];
    const ink = new InkRunner(registry.compiledDialogue.get('rainbow.ink')!, 'rainbow', {
      questState: () => 'none', hasItem: () => false, flag: () => false, hour: () => 21, isNight: () => true, currentAct: () => '', npcName: (id) => id,
    }, (c) => cmds.push(c));
    expect(ink.next().lines[0]).toEqual({ text: 'Far out. Have you seen the sky tonight?', speaker: 'rainbow' });
    expect(ink.choose(0).ended).toBe(true);
    expect(cmds).toEqual([{ type: 'setFlag', flag: 'met_rainbow' }]);
  });
});
