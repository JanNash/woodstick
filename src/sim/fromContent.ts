import type { ContentRegistry } from '../content/registry.ts';
import type { CommandSource } from './commands.ts';
import { Sim } from './sim.ts';
import { boundsFromRegion, collidersFromRegion } from './systems/collision.ts';
import { createTerrain } from './terrain.ts';
import { parseFestivalTime } from '../content/time.ts';
import type { Act } from '../content/schemas/lineup.ts';
import type { Region } from '../content/schemas/map.ts';
import { inkWrites } from '../content/inkTags.ts';
import { sortActs } from './systems/lineup.ts';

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
        npcs: registry.npcs.map((n) => ({
          id: n.id,
          schedule: n.schedule.map((e) => ({ from: parseFestivalTime(e.from), to: parseFestivalTime(e.to), activity: e.activity, place: e.place, area: e.area })),
          dialogue: n.dialogue === undefined ? undefined : inkWrites(registry.get<string>(`dialogue/${n.dialogue}`)?.value ?? ''),
        })),
        areas: new Map(region.areas.map((a) => [a.id, { id: a.id, x: region.origin.x + a.center.x, z: region.origin.z + a.center.z, radius: a.radius }])),
        ...stageAt(registry, region),
        acts: sortActs(registry.list<Act>('act').map(([, e]) => ({ id: e.value.id, from: parseFestivalTime(e.value.from), to: parseFestivalTime(e.value.to) }))),
        items: new Set(registry.items.map((i) => i.id)),
        // Spawns are placed in the player's region, like the spawn point.
        quests: registry.quests.map((q) => ({
          id: q.id,
          objectives: q.objectives,
          on_complete: q.on_complete,
          spawns: q.spawns.map((s) => ({ id: s.id, item: s.item, x: region.origin.x + s.at.x, z: region.origin.z + s.at.z, while: s.while })),
        })),
        places: new Map(
          region.props.map((p) => [
            p.id,
            {
              id: p.id, x: region.origin.x + p.at.x, z: region.origin.z + p.at.z,
              radius: 'circle' in p.shape ? p.shape.circle.r : Math.max(p.shape.box.w, p.shape.box.d) / 2,
              rot: (p.rot_deg * Math.PI) / 180,
              ...('box' in p.shape ? { w: p.shape.box.w, d: p.shape.box.d } : {}),
            },
          ]),
        ),
      },
    },
    source,
  );
}

/** Centre of the lineup's stage prop, if it is in this region. */
function stageAt(registry: ContentRegistry, region: Region): { stage?: { x: number; z: number } } {
  const id = registry.lineup?.stage;
  const p = id !== undefined ? region.props.find((q) => q.id === id) : undefined;
  return p ? { stage: { x: region.origin.x + p.at.x, z: region.origin.z + p.at.z } } : {};
}
