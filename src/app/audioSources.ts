import type { CategoryCurve } from '../audio/distance.ts';
import type { SourceDef } from '../audio/source.ts';
import type { V3 } from '../audio/listener.ts';
import type { ContentRegistry } from '../content/registry.ts';
import type { AudioEntry } from '../content/schemas/audio.ts';
import type { Config } from '../content/schemas/config.ts';
import type { Region, Sound } from '../content/schemas/map.ts';
import type { LineupMeta } from '../content/registry.ts';
import type { Act } from '../content/schemas/lineup.ts';
import type { StageMix } from '../audio/stageMix.ts';
import type { Fades } from '../audio/fades.ts';
import type { BedDef } from '../audio/bed.ts';
import { dbToGain } from '../audio/distance.ts';
import { PHASES, type Phase, type PhaseWeights } from '../sim/sun.ts';

/** What sources need to know about NPCs each frame. */
export interface NpcAudioView {
  /** Where an NPC's own sound comes from, or null when it shouldn't sound (absent, walking, asleep). */
  soundPosition(id: string): V3 | null;
  /** NPCs are sitting at this prop now. */
  occupied(propId: string): boolean;
}
import type { Terrain } from '../sim/terrain.ts';

/** A seated figure's sound comes from about chest/guitar height. */
const SEATED_HEIGHT_M = 0.8;

export function resolveAudio(registry: ContentRegistry, audioId: string): { entry: AudioEntry; base: string } | undefined {
  const e = registry.get<AudioEntry>(`audio/${audioId}`);
  const pack = e && registry.pack(e.origin.pack);
  return e && pack ? { entry: e.value, base: pack.base } : undefined;
}

/**
 * Positional sources from content: map sound emitters and NPC audio. Positions are read
 * each frame; NPC sounds follow the NPC's position in the sim (absent NPCs are silent).
 */
export function buildSourceDefs(
  registry: ContentRegistry,
  config: Config,
  terrainFor: (region: Region) => Terrain,
  npcs: NpcAudioView,
  stage: StageMix,
  fades: Fades,
  daylight: () => PhaseWeights,
): SourceDef[] {
  const curves = config.audio.categories as Record<string, CategoryCurve>;
  const defs: SourceDef[] = [];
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
    for (const s of region.sounds) {
      const prop = s.prop !== undefined ? region.props.find((p) => p.id === s.prop) : undefined;
      const xz = prop ? prop.at : s.at!;
      const pos = placePos(region, terrain, xz.x, xz.z, s.height);
      const common = { channel: s.channel, sync: s.sync === undefined ? undefined : `${region.id}/${s.sync}`, position: () => pos };
      const during = s.during;
      const occupiedBy = s.when_occupied ? s.prop : undefined;
      const phases = s.phases;
      const gate = during !== undefined ? () => stage.phaseLevel(during)
        : occupiedBy !== undefined ? () => fades.level(`occupied/${region.id}/${s.id}`, npcs.occupied(occupiedBy)) : undefined;
      const phaseLevel = phases === undefined ? gate : () => phaseLevelOf(phases, daylight()) * (gate ? gate() : 1);
      if (s.audio !== undefined) {
        const b = base(s.audio, s.gain_db);
        if (b) defs.push({ id: `${region.id}/${s.id}`, ...b, ...common, level: phaseLevel });
        continue;
      }
      // Stage feed: one source per stage loop, each faded by the stage mix.
      for (const audioId of stageAudioIds(registry)) {
        const b = base(audioId, s.gain_db);
        if (b) defs.push({ id: stageSourceId(region, s, audioId), ...b, ...common, level: () => stage.level(audioId) * (phaseLevel ? phaseLevel() : 1) });
      }
    }
  }

  for (const npc of registry.npcs) {
    if (npc.audio === undefined) continue;
    const b = base(npc.audio, 0);
    if (!b) continue;
    // Keeps the last position while fading out after the NPC stops (stands up, walks off).
    let last: V3 | null = null;
    defs.push({
      id: `npc/${npc.id}`,
      ...b,
      owner: npc.id,
      level: () => fades.level(`npc/${npc.id}`, npcs.soundPosition(npc.id) !== null),
      position: () => {
        const n = npcs.soundPosition(npc.id);
        if (n) last = { x: n.x, y: n.y + SEATED_HEIGHT_M, z: n.z };
        return last;
      },
    });
  }
  return defs;
}

/** Every loop the stage can play: the acts' loops and the changeover loop. */
export function stageAudioIds(registry: ContentRegistry): string[] {
  const ids = new Set<string>();
  const meta = registry.get<LineupMeta>('lineup/main');
  if (meta) ids.add(meta.value.changeover_audio);
  for (const [, e] of registry.list<Act>('act')) ids.add(e.value.audio);
  return [...ids];
}

export function stageSourceId(region: Region, sound: Sound, audioId: string): string {
  return `${region.id}/${sound.id}:${audioId}`;
}

/** Amplitude 0..1 for something heard during `phases`: equal-power, so neighbours crossfade evenly (plan §3.8). */
export const phaseLevelOf = (phases: readonly Phase[], w: PhaseWeights): number => Math.sqrt(Math.min(1, phases.reduce((sum, p) => sum + w[p], 0)));

/** The ambience beds of the config, crossfaded with the time of day. */
export function buildBedDefs(registry: ContentRegistry, config: Config, daylight: () => PhaseWeights): BedDef[] {
  const beds = config.audio.beds;
  return PHASES.flatMap((phase) => {
    const audioId = beds[phase];
    const r = audioId === undefined ? undefined : resolveAudio(registry, audioId);
    if (audioId === undefined || !r) return [];
    const gain = dbToGain(beds.gain_db + r.entry.trim_db);
    return [{ id: `bed/${phase}`, audioId, loop: r.entry.loop, level: () => gain * phaseLevelOf([phase], daylight()) }];
  });
}
