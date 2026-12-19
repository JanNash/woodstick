/**
 * NPC behaviour from schedules (plans M5, M6). The active schedule entry picks a spot:
 * a seat around a place (sit, strum, talk, eat), a sleeping spot beside a tent, or a
 * point in an area (wander, dance, watchStage). NPCs walk there by steering straight at
 * it, sliding along obstacles and keeping apart from each other (no navmesh). Wanderers
 * pause, then pick a new point. Pure and deterministic: randomness is hash-based on the
 * NPC id and a counter kept in its state.
 */
import { hash01, type Vec3 } from '../../core/math.ts';
import type { Terrain } from '../terrain.ts';
import { resolveCircle, type Bounds, type Collider } from './collision.ts';

/** Activities that happen on a seat at a place. */
export const SEATED = new Set(['sit', 'strum', 'talk', 'eat']);

export interface PlaceDef {
  id: string;
  x: number;
  z: number;
  /** Footprint radius; seats ring it at radius + SEAT_GAP. */
  radius: number;
  /** Rotation (radians) and box size, for tents (sleeping spots). */
  rot?: number;
  w?: number;
  d?: number;
}

export interface AreaDef {
  id: string;
  x: number;
  z: number;
  radius: number;
}

export interface NpcScheduleEntry {
  from: number;
  to: number;
  activity: string;
  place?: string | undefined;
  area?: string | undefined;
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
  /** Walking to the current spot (presentation shows the walk pose). */
  moving: boolean;
  /** Metres walked in total (drives the walk cycle). */
  walked: number;
  /** Where the NPC is heading or standing (world xz) and the yaw to take there. */
  goal: { x: number; z: number; yaw: number } | null;
  /** Schedule entry being carried out (its start time), to notice changes. */
  entryFrom: number | null;
  /** Seconds left to linger at a wander point. */
  wait: number;
  /** Counter for hash-based random choices. */
  rolls: number;
  /** Seconds left walking around an obstacle, and to which side (±1). */
  detour: number;
  detourSide: number;
}

export interface NpcWorld {
  places: ReadonlyMap<string, PlaceDef>;
  areas: ReadonlyMap<string, AreaDef>;
  terrain: Terrain;
  colliders: readonly Collider[];
  bounds: Bounds;
  /** Where watchers and dancers face. */
  stage: { x: number; z: number } | null;
}

export const SEAT_GAP = 1.3;
export const NPC_RADIUS = 0.3;
/** Walking speed range, m/s (each NPC has its own pace). */
export const NPC_WALK = [1.1, 1.5] as const;
const ARRIVE = 0.25;
const KEEP_APART = 0.75;

export function createNpcStates(defs: readonly NpcDef[]): NpcState[] {
  return defs.map((d) => ({
    id: d.id, present: false, activity: 'none', place: null, pos: { x: 0, y: 0, z: 0 }, yaw: 0,
    moving: false, walked: 0, goal: null, entryFrom: null, wait: 0, rolls: 0, detour: 0, detourSide: 1,
  }));
}

export function npcSpeed(id: string): number {
  return NPC_WALK[0] + (NPC_WALK[1] - NPC_WALK[0]) * hash01(`${id}/pace`);
}

export interface StepOptions {
  /** Teleport everyone to their spot (start, or after a time jump). */
  snap: boolean;
  /** Others keep their distance from the player too. */
  player?: { x: number; z: number } | undefined;
}

/** Update every NPC for festival time t, moving them by dt sim seconds (0 while paused). */
export function stepNpcs(states: NpcState[], defs: readonly NpcDef[], world: NpcWorld, t: number, dt: number, opts: StepOptions = { snap: false }): void {
  const entries = defs.map((d) => d.schedule.find((e) => t >= e.from && t < e.to));
  // Who shares a place this tick (seats and tent spots are shared out by id order).
  const atPlace = new Map<string, string[]>();
  defs.forEach((d, i) => {
    const e = entries[i];
    if (e?.place !== undefined && (SEATED.has(e.activity) || e.activity === 'sleep') && world.places.has(e.place)) {
      const key = `${e.activity === 'sleep' ? 'sleep' : 'seat'}:${e.place}`;
      const list = atPlace.get(key) ?? [];
      list.push(d.id);
      atPlace.set(key, list);
    }
  });
  for (const list of atPlace.values()) list.sort();

  defs.forEach((d, i) => {
    const s = states[i]!;
    const e = entries[i];
    if (!e) {
      s.present = false;
      s.activity = 'none';
      s.place = null;
      s.moving = false;
      s.entryFrom = null;
      return;
    }
    const changed = s.entryFrom !== e.from;
    const snap = opts.snap || !s.present;
    s.entryFrom = e.from;
    s.activity = e.activity;
    s.place = e.place ?? null;
    s.present = true;

    // Fixed spots are recomputed each tick (a group's seats move when someone joins);
    // roaming spots are rolled when the entry starts and after each wait.
    if (SEATED.has(e.activity) || e.activity === 'sleep') {
      s.goal = fixedSpot(d.id, e, world, atPlace) ?? roamSpot(s, e, world);
    } else if (changed || !s.goal) {
      s.goal = roamSpot(s, e, world);
      s.wait = 0;
    }
    if (!s.goal) {
      s.present = false;
      return;
    }
    if (snap) {
      s.pos.x = s.goal.x;
      s.pos.z = s.goal.z;
      s.pos.y = world.terrain.heightAt(s.pos.x, s.pos.z);
      s.yaw = s.goal.yaw;
      s.moving = false;
      return;
    }
    walkTowards(s, states, world, dt, opts.player);
    if (!s.moving && e.activity === 'wander' && dt > 0) {
      // Linger a while, then stroll on.
      if (s.wait <= 0) s.wait = 4 + 10 * hash01(`${d.id}/wait/${s.rolls}`);
      s.wait -= dt;
      if (s.wait <= 0) {
        s.rolls++;
        s.goal = roamSpot(s, e, world);
      }
    }
  });
}

/** Seat around a place, or a sleeping spot beside a tent. */
function fixedSpot(id: string, e: NpcScheduleEntry, world: NpcWorld, atPlace: Map<string, string[]>): NpcState['goal'] {
  const place = e.place !== undefined ? world.places.get(e.place) : undefined;
  if (!place) return null;
  if (e.activity === 'sleep') {
    const group = atPlace.get(`sleep:${place.id}`)!;
    const k = group.indexOf(id);
    // Lie along the tent's long axis, beside it, one after another outwards.
    const rot = place.rot ?? 0;
    const side = (place.w ?? 2 * place.radius) / 2 + 0.45 + 0.65 * k;
    const lx = side * (k % 2 === 0 ? 1 : -1);
    return { x: place.x + lx * Math.cos(rot), z: place.z - lx * Math.sin(rot), yaw: rot };
  }
  const group = atPlace.get(`seat:${place.id}`)!;
  const k = group.indexOf(id);
  const angle = 2 * Math.PI * (hash01(place.id) + k / group.length);
  const r = place.radius + SEAT_GAP;
  const x = place.x + Math.sin(angle) * r;
  const z = place.z + Math.cos(angle) * r;
  // Face the centre: forward (−sin yaw, −cos yaw) = (centre − pos) / r.
  return { x, z, yaw: Math.atan2(x - place.x, z - place.z) };
}

/** A random point in the entry's area (or near its place), clear of obstacles. */
function roamSpot(s: NpcState, e: NpcScheduleEntry, world: NpcWorld): NpcState['goal'] {
  const area = e.area !== undefined ? world.areas.get(e.area) : undefined;
  const place = e.place !== undefined ? world.places.get(e.place) : undefined;
  const c = area ?? (place ? { x: place.x, z: place.z, radius: place.radius + 4 } : null);
  if (!c) return null;
  const r = c.radius * 0.9 * Math.sqrt(hash01(`${s.id}/r/${s.rolls}`));
  const a = 2 * Math.PI * hash01(`${s.id}/a/${s.rolls}`);
  const p = { x: c.x + Math.sin(a) * r, z: c.z + Math.cos(a) * r };
  resolveCircle(p, NPC_RADIUS + 0.2, world.colliders, world.bounds);
  const faceStage = (e.activity === 'watchStage' || e.activity === 'dance') && world.stage;
  const yaw = faceStage ? Math.atan2(p.x - world.stage!.x, p.z - world.stage!.z) : 2 * Math.PI * hash01(`${s.id}/yaw/${s.rolls}`);
  return { ...p, yaw };
}

/** Steer straight at the goal; slide along obstacles; keep apart from others. */
function walkTowards(s: NpcState, all: readonly NpcState[], world: NpcWorld, dt: number, player: { x: number; z: number } | undefined): void {
  const g = s.goal!;
  let dx = g.x - s.pos.x;
  let dz = g.z - s.pos.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= ARRIVE) {
    // Final approach: straight onto the spot at walking pace (no avoidance), then settle.
    const k = dist < 1e-6 ? 1 : Math.min(1, (npcSpeed(s.id) * dt) / dist);
    s.pos.x += (g.x - s.pos.x) * k;
    s.pos.z += (g.z - s.pos.z) * k;
    s.walked += dist * k;
    s.moving = k < 1;
    if (!s.moving) s.yaw = g.yaw;
    s.pos.y = world.terrain.heightAt(s.pos.x, s.pos.z);
    return;
  }
  s.moving = true;
  if (dt <= 0) return;
  const step = Math.min(dist, npcSpeed(s.id) * dt);
  dx /= dist;
  dz /= dist;
  if (s.detour > 0) {
    // Turn 70° to one side to get round an obstacle.
    const a = 1.22 * s.detourSide;
    const c = Math.cos(a), sn = Math.sin(a);
    [dx, dz] = [dx * c - dz * sn, dx * sn + dz * c];
    s.detour -= dt;
  }
  const before = { x: s.pos.x, z: s.pos.z };
  s.pos.x += dx * step;
  s.pos.z += dz * step;
  // Separation from other present NPCs and the player.
  const push = (ox: number, oz: number) => {
    const px = s.pos.x - ox, pz = s.pos.z - oz;
    const d = Math.hypot(px, pz);
    if (d > 1e-6 && d < KEEP_APART) {
      const k = Math.min(step, (KEEP_APART - d) * 0.5) / d;
      s.pos.x += px * k;
      s.pos.z += pz * k;
    }
  };
  for (const o of all) if (o !== s && o.present && o.moving) push(o.pos.x, o.pos.z);
  if (player) push(player.x, player.z);
  resolveCircle(s.pos, NPC_RADIUS, world.colliders, world.bounds);
  const mx = s.pos.x - before.x, mz = s.pos.z - before.z;
  const moved = Math.hypot(mx, mz);
  s.walked += moved;
  if (moved > 1e-4) s.yaw = Math.atan2(-mx, -mz);
  // Blocked (moved under a third of the step): walk round for a second.
  if (moved < step * 0.35 && s.detour <= 0) {
    s.detour = 1;
    s.detourSide = hash01(`${s.id}/side/${Math.round(s.walked)}`) < 0.5 ? 1 : -1;
  }
  s.pos.y = world.terrain.heightAt(s.pos.x, s.pos.z);
}
