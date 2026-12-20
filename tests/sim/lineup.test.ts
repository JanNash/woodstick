import { describe, expect, it } from 'vitest';
import { currentAct, sortActs, type ActDef } from '../../src/sim/systems/lineup.ts';
import { parseFestivalTime as t } from '../../src/content/time.ts';
import { LocalSink, Sim } from '../../src/sim/index.ts';

const acts: ActDef[] = sortActs([
  { id: 'molehill', from: t('Sat 21:00'), to: t('Sat 22:00') },
  { id: 'heap', from: t('Sat 19:30'), to: t('Sat 20:30') },
  { id: 'bread', from: t('Sat 22:45'), to: t('Sun 00:30') },
]);

describe('currentAct (plan M6)', () => {
  it('closed before the first act and from the end of the last', () => {
    expect(currentAct(acts, t('Sat 19:29'))).toEqual({ phase: 'closed', act: null, prev: null });
    expect(currentAct(acts, t('Sun 00:30'))).toEqual({ phase: 'closed', act: null, prev: null });
    expect(currentAct([], t('Sat 20:00')).phase).toBe('closed');
  });
  it('an act runs from its start (inclusive) to its end (exclusive)', () => {
    expect(currentAct(acts, t('Sat 19:30'))).toEqual({ phase: 'act', act: 'heap', prev: null });
    expect(currentAct(acts, t('Sat 20:30') - 0.001).act).toBe('heap');
    expect(currentAct(acts, t('Sun 00:30') - 0.001)).toEqual({ phase: 'act', act: 'bread', prev: null });
  });
  it('between acts is a changeover naming the previous and next act', () => {
    expect(currentAct(acts, t('Sat 20:30'))).toEqual({ phase: 'changeover', act: 'molehill', prev: 'heap' });
    expect(currentAct(acts, t('Sat 21:00') - 0.001).phase).toBe('changeover');
    expect(currentAct(acts, t('Sat 22:00'))).toEqual({ phase: 'changeover', act: 'bread', prev: 'molehill' });
  });
  it('acts across midnight work (festival time is continuous)', () => {
    expect(currentAct(acts, t('Sun 00:00')).act).toBe('bread');
  });
  it('the sim snapshot carries the stage state and follows the clock', () => {
    const sink = new LocalSink();
    const sim = new Sim({ seed: 1, spawn: { x: 0, y: 0, z: 0 }, debug: true, clock: { start: t('Sat 20:29'), scale: 1, maxScale: 1000 }, world: {
      terrain: { heightAt: () => 0, mudAt: () => 0 }, colliders: [], bounds: { minX: -1e9, maxX: 1e9, minZ: -1e9, maxZ: 1e9 },
      movement: { walkSpeed: 1.4, sprintSpeed: 3.5 }, playerRadius: 0.3, npcs: [], places: new Map(), acts,
    } }, sink);
    expect(sim.current.stage).toEqual({ phase: 'act', act: 'heap', prev: null });
    sink.push({ type: 'jumpTime', seconds: 120 });
    sim.tick(1 / 30);
    expect(sim.current.stage).toEqual({ phase: 'changeover', act: 'molehill', prev: 'heap' });
  });
});

describe('adding an act is data only (plan M6 AC)', () => {
  it('an act added to lineup.yaml and names.yaml plays at its time', async () => {
    const { basePack, load } = await import('../content/helpers.ts');
    const { createSimFromContent } = await import('../../src/sim/index.ts');
    const files = basePack();
    files['base/lineup.yaml'] += '  - { id: act_c, from: "Sat 22:30", to: "Sat 23:30", audio: stage_a, bpm: 90, band: [ { instrument: vocals }, { instrument: keys } ] }\n';
    files['base/names.yaml'] += '  act_c: "Act C"\n';
    const { messages, registry } = await load(files);
    expect(messages).toEqual([]);
    const sink = new LocalSink();
    const sim = createSimFromContent(registry, sink, { debug: true });
    sink.push({ type: 'jumpTime', seconds: t('Sat 22:45') - sim.festivalTime });
    sim.tick(1 / 30);
    expect(sim.current.stage).toEqual({ phase: 'act', act: 'act_c', prev: null });
    expect(registry.actName('act_c')).toBe('Act C');
  });
});

describe('stage events (M6 review S2)', () => {
  it('a tick across two act boundaries reports one stageChanged and one actStarted, for the last act', async () => {
    const { basePack, load } = await import('../content/helpers.ts');
    const { createSimFromContent } = await import('../../src/sim/index.ts');
    const { registry } = await load(basePack());
    const sink = new LocalSink();
    const sim = createSimFromContent(registry, sink, { debug: true });
    sink.push({ type: 'jumpTime', seconds: t('Sat 18:30') - sim.festivalTime });
    sim.tick(1 / 30);
    sim.events.drain();
    // One tick from 18:30 to 21:00: past act_a (19:00–20:00) and into act_b (20:30).
    sink.push({ type: 'jumpTime', seconds: t('Sat 21:00') - sim.festivalTime });
    sim.tick(1 / 30);
    sim.tick(1 / 30);
    const ev = sim.events.drain().filter((e) => e.type === 'actStarted' || e.type === 'stageChanged');
    expect(ev.filter((e) => e.type === 'actStarted')).toEqual([{ type: 'actStarted', act: 'act_b' }]);
    expect(ev.filter((e) => e.type === 'stageChanged')).toHaveLength(1);
  });
});

describe('nextStageBoundary', () => {
  it('finds the next act start or end, and null after the last', async () => {
    const { nextStageBoundary } = await import('../../src/sim/systems/lineup.ts');
    const acts = [
      { id: 'a', from: t('Sat 19:00'), to: t('Sat 20:00') },
      { id: 'b', from: t('Sat 20:30'), to: t('Sat 22:00') },
    ];
    expect(nextStageBoundary(acts, t('Sat 18:00'))).toBe(t('Sat 19:00'));
    expect(nextStageBoundary(acts, t('Sat 19:00'))).toBe(t('Sat 20:00'));
    expect(nextStageBoundary(acts, t('Sat 20:10'))).toBe(t('Sat 20:30'));
    expect(nextStageBoundary(acts, t('Sat 22:00'))).toBeNull();
  });

  it('prevStageBoundary goes one boundary back, also right after landing 1 s past one', async () => {
    const { prevStageBoundary } = await import('../../src/sim/systems/lineup.ts');
    const acts = [
      { id: 'a', from: t('Sat 19:00'), to: t('Sat 20:00') },
      { id: 'b', from: t('Sat 20:30'), to: t('Sat 22:00') },
    ];
    expect(prevStageBoundary(acts, t('Sat 21:00'))).toBe(t('Sat 20:30'));
    expect(prevStageBoundary(acts, t('Sat 20:30') + 1)).toBe(t('Sat 20:00'));
    expect(prevStageBoundary(acts, t('Sat 19:00') + 1)).toBeNull();
  });
});
