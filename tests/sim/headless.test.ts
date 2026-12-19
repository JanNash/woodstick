// Runs in Vitest's Node environment (no DOM): proves the sim works headless, as the
// multiplayer server will run it (plan §10).
import { describe, expect, it } from 'vitest';
import { LocalSink, Sim } from '../../src/sim/index.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

describe('headless sim', () => {
  it('has no DOM globals in this environment', () => {
    expect(typeof (globalThis as Record<string, unknown>).window).toBe('undefined');
    expect(typeof (globalThis as Record<string, unknown>).document).toBe('undefined');
  });

  it('boots from base content and runs 1000 ticks', async () => {
    const { registry, errors } = await loadContentFromDisk();
    expect(errors).toEqual([]);
    const config = registry.config!;
    const sink = new LocalSink();
    const sim = new Sim({ seed: config.sim.seed, spawn: { x: config.player.spawn.x, y: 0, z: config.player.spawn.z } }, sink);
    for (let i = 0; i < 1000; i++) {
      if (i % 50 === 0) sink.push({ type: 'move', forward: 1, right: 0, sprint: false, yaw: i / 100, pitch: 0 });
      sim.tick(1 / config.sim.rate);
    }
    expect(sim.state.tick).toBe(1000);
    expect(sim.state.simTime).toBeCloseTo(1000 / 30, 6);
  });
});
