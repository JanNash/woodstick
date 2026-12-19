import type { CategoryCurve } from '../audio/distance.ts';
import type { SourceDef } from '../audio/source.ts';
import type { V3 } from '../audio/listener.ts';
import type { ContentRegistry } from '../content/registry.ts';
import type { AudioEntry } from '../content/schemas/audio.ts';
import type { Config } from '../content/schemas/config.ts';
import type { Region } from '../content/schemas/map.ts';
import { activeEntry, parseSchedule } from '../sim/schedule.ts';
import type { Terrain } from '../sim/terrain.ts';

/** Until M5 places figures on seats, an NPC's sound sits this far uphill (+z) of its place. */
const SEAT_OFFSET_M = 1.6;
const SEATED_HEIGHT_M = 0.9;

export function resolveAudio(registry: ContentRegistry, audioId: string): { entry: AudioEntry; base: string } | undefined {
  const e = registry.get<AudioEntry>(`audio/${audioId}`);
  const pack = e && registry.pack(e.origin.pack);
  return e && pack ? { entry: e.value, base: pack.base } : undefined;
}

/**
 * Positional sources from content: map sound emitters and NPC audio (plan M4). Positions
 * are read each frame; NPC sounds follow the NPC's schedule place (M6 moves NPCs in the sim).
 */
export function buildSourceDefs(
  registry: ContentRegistry,
  config: Config,
  terrainFor: (region: Region) => Terrain,
  festivalTime: () => number,
): SourceDef[] {
  const curves = config.audio.categories as Record<string, CategoryCurve>;
  const defs: SourceDef[] = [];
  const places = new Map<string, V3>();
  const placePos = (region: Region, terrain: Terrain, x: number, z: number, h: number): V3 => {
    const wx = region.origin.x + x;
    const wz = region.origin.z + z;
    return { x: wx, y: terrain.heightAt(wx, wz) + h, z: wz };
  };
  const base = (audioId: string, gainDb: number) => {
    const r = resolveAudio(registry, audioId);
    if (!r) return null;
    const curve = curves[r.entry.category];
    if (!curve) return null;
    return { audioId, category: r.entry.category, curve, gainDb: r.entry.trim_db + gainDb, loop: r.entry.loop };
  };

  for (const region of registry.regions) {
    const terrain = terrainFor(region);
    for (const p of region.props) places.set(p.id, placePos(region, terrain, p.at.x, p.at.z, 0));
    for (const s of region.sounds) {
      const b = base(s.audio, s.gain_db);
      if (!b) continue;
      const prop = s.prop !== undefined ? region.props.find((p) => p.id === s.prop) : undefined;
      const xz = prop ? prop.at : s.at!;
      const pos = placePos(region, terrain, xz.x, xz.z, s.height);
      defs.push({ id: `${region.id}/${s.id}`, ...b, channel: s.channel, sync: s.sync === undefined ? undefined : `${region.id}/${s.sync}`, position: () => pos });
    }
  }

  for (const npc of registry.npcs) {
    if (npc.audio === undefined) continue;
    const b = base(npc.audio, 0);
    if (!b) continue;
    const schedule = parseSchedule(npc.schedule);
    defs.push({
      id: `npc/${npc.id}`,
      ...b,
      position: () => {
        const e = activeEntry(schedule, festivalTime());
        // Only seated NPCs play (the guitarist at the fire); M6 adds walking sources.
        if (!e || e.activity !== 'sit' || e.place === undefined) return null;
        const p = places.get(e.place);
        return p ? { x: p.x, y: p.y + SEATED_HEIGHT_M, z: p.z + SEAT_OFFSET_M } : null;
      },
    });
  }
  return defs;
}
