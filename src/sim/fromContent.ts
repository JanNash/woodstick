import type { ContentRegistry } from '../content/registry.ts';
import type { CommandSource } from './commands.ts';
import { Sim } from './sim.ts';
import { boundsFromRegion, collidersFromRegion } from './systems/collision.ts';
import { createTerrain } from './terrain.ts';
import { parseFestivalTime } from '../content/time.ts';

/** Build a Sim from validated content (no Zod at runtime in the sim). */
export function createSimFromContent(registry: ContentRegistry, source: CommandSource, opts: { debug?: boolean } = {}): Sim {
  const config = registry.config;
  if (!config) throw new Error('No config in content');
  const region = registry.regions.find((r) => r.id === config.player.region);
  if (!region) throw new Error(`Unknown region ${config.player.region}`);
  const spawn = { x: region.origin.x + config.player.spawn.x, y: 0, z: region.origin.z + config.player.spawn.z };
  return new Sim(
    {
      seed: config.sim.seed,
      debug: opts.debug ?? false,
      clock: { start: parseFestivalTime(config.clock.start), scale: config.clock.scale, maxScale: config.clock.max_scale },
      spawn,
      spawnYaw: (config.player.yaw_deg * Math.PI) / 180,
      world: {
        terrain: createTerrain(region),
        colliders: collidersFromRegion(region),
        bounds: boundsFromRegion(region),
        movement: { walkSpeed: config.player.walk_speed, sprintSpeed: config.player.sprint_speed },
        playerRadius: config.player.radius,
      },
    },
    source,
  );
}
