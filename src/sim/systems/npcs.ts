/**
 * NPC placement from schedules (plan M5). Seated activities put the NPC on a seat around
 * its place, facing the centre. M6 adds walking between places and the other activities;
 * until then, NPCs whose entry isn't seated are absent. Pure and deterministic.
 */
import { hash01, type Vec3 } from '../../core/math.ts';
import type { Terrain } from '../terrain.ts';

/** Activities that happen on a seat at a place. */
export const SEATED = new Set(['sit', 'strum', 'talk']);

export interface PlaceDef {
  id: string;
  x: number;
  z: number;
  /** Footprint radius; seats ring it at radius + SEAT_GAP. */
  radius: number;
}

export interface NpcScheduleEntry {
  from: number;
  to: number;
  activity: string;
  place?: string | undefined;
}

export interface NpcDef {
  id: string;
  schedule: readonly NpcScheduleEntry[];
}

export interface NpcState {
  id: string;
  present: boolean;
  activity: string;
  place: string | null;
  pos: Vec3;
  /** Faces along (−sin yaw, −cos yaw), like the player. */
  yaw: number;
}

export const SEAT_GAP = 1.3;

export function createNpcStates(defs: readonly NpcDef[]): NpcState[] {
  return defs.map((d) => ({ id: d.id, present: false, activity: 'none', place: null, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }));
}

/** Update every NPC for festival time t. */
export function stepNpcs(states: NpcState[], defs: readonly NpcDef[], places: ReadonlyMap<string, PlaceDef>, terrain: Terrain, t: number): void {
  // Who sits where this tick: seats are shared out by id order, evenly around the place.
  const atPlace = new Map<string, string[]>();
  const entries = defs.map((d) => d.schedule.find((e) => t >= e.from && t < e.to));
  defs.forEach((d, i) => {
    const e = entries[i];
    if (e && SEATED.has(e.activity) && e.place !== undefined && places.has(e.place)) {
      const list = atPlace.get(e.place) ?? [];
      list.push(d.id);
      atPlace.set(e.place, list);
    }
  });
  for (const list of atPlace.values()) list.sort();

  defs.forEach((d, i) => {
    const s = states[i]!;
    const e = entries[i];
    const place = e?.place !== undefined ? places.get(e.place) : undefined;
    if (!e || !place || !SEATED.has(e.activity)) {
      s.present = false;
      s.activity = e?.activity ?? 'none';
      s.place = null;
      return;
    }
    const group = atPlace.get(place.id)!;
    const k = group.indexOf(d.id);
    const angle = 2 * Math.PI * (hash01(place.id) + k / group.length);
    const r = place.radius + SEAT_GAP;
    const x = place.x + Math.sin(angle) * r;
    const z = place.z + Math.cos(angle) * r;
    s.present = true;
    s.activity = e.activity;
    s.place = place.id;
    s.pos = { x, y: terrain.heightAt(x, z), z };
    // Face the centre: forward (−sin yaw, −cos yaw) = (centre − pos) / r.
    s.yaw = Math.atan2(x - place.x, z - place.z);
  });
}
