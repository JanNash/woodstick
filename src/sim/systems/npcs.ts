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

/** What a dialogue file can write (its tags): the sim accepts nothing else from that conversation. */
export interface DialogueWrites {
  flags: ReadonlySet<string>;
  quests: ReadonlySet<string>;
  gives: ReadonlySet<string>;
  takes: ReadonlySet<string>;
}

export interface NpcDef {
  id: string;
  schedule: readonly NpcScheduleEntry[];
  /** Set for NPCs with a dialogue file (plan M8): they can be talked to. */
  dialogue?: DialogueWrites | undefined;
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
  /** World heading (x = sin, z = cos) held while detouring. */
  detourDir: number;
  /** Seconds walking without getting closer to the goal (safety net: snap after STUCK_S). */
  stuck: number;
  /** Closest distance to the current goal so far. */
  best: number;
  /** In conversation with the player: stands still and faces them (plan M8). */
  talking: boolean;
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
/** Walking this long without getting closer to the goal: give up and appear there. */
const STUCK_S = 15;
/** Walk at most this share of an entry's remaining real time; farther and the NPC appears at the spot (plan Q5). */
const WALK_SHARE = 0.25;
const KEEP_APART = 0.75;

export function createNpcStates(defs: readonly NpcDef[]): NpcState[] {
  return defs.map((d) => ({
    id: d.id, present: false, activity: 'none', place: null, pos: { x: 0, y: 0, z: 0 }, yaw: 0,
    moving: false, walked: 0, goal: null, entryFrom: null, wait: 0, rolls: 0, detour: 0, detourSide: 1, detourDir: 0, stuck: 0, best: Infinity, talking: false,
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
  /** Festival seconds per sim second now: an NPC who couldn't walk to its spot before its entry ends appears there instead. */
  scale?: number | undefined;
  /** The NPC the player is talking to: it holds still and turns to the player. */
  talkingTo?: string | null | undefined;
}

/** Update every NPC for festival time t, moving them by dt sim seconds (0 while paused). */
export function stepNpcs(states: NpcState[], defs: readonly NpcDef[], world: NpcWorld, t: number, dt: number, opts: StepOptions = { snap: false }): void {
  const entries = defs.map((d) => d.schedule.find((e) => t >= e.from && t < e.to));
  const atPlace = placeGroups(defs);

  defs.forEach((d, i) => {
    const s = states[i]!;
    const e = entries[i];
    s.talking = false;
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

    // Fixed spots are recomputed each tick (cheap; a seat belongs to one NPC all night);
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
    if (changed) {
      s.stuck = 0;
      s.best = Infinity;
    }
    if (opts.talkingTo === d.id && opts.player && !snap) {
      // In conversation: stop where it is and face the player.
      s.talking = true;
      s.moving = false;
      s.yaw = Math.atan2(-(opts.player.x - s.pos.x), -(opts.player.z - s.pos.z));
      return;
    }
    const dist = Math.hypot(s.goal.x - s.pos.x, s.goal.z - s.pos.z);
    // Too far to walk before the entry ends at the current time scale (fast-forward), or
    // stuck behind something: appear at the spot.
    const scale = opts.scale ?? 0;
    // (Not for a wanderer's next stroll: missing that before the entry ends doesn't matter.)
    const tooFar = dt > 0 && scale > 0 && e.activity !== 'wander' && dist > ARRIVE && dist / npcSpeed(d.id) > (WALK_SHARE * (e.to - t)) / scale;
    if (dt > 0 && dist > ARRIVE) {
      if (dist < s.best - 0.05) {
        s.best = dist;
        s.stuck = 0;
      } else s.stuck += dt;
    }
    if (snap || tooFar || s.stuck > STUCK_S) {
      s.stuck = 0;
      s.best = Infinity;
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
        s.stuck = 0;
        s.best = Infinity;
      }
    }
  });
}

/**
 * The heading nearest to `toGoal` along which the next 1.5 m are free. It keeps to the side
 * it chose last (following the obstacle's edge) and turns the other way only if that side
 * is closed; the first choice is whichever side opens up with the smaller turn.
 */
function clearHeading(s: NpcState, toGoal: number, world: NpcWorld, fresh: boolean): number {
  const free = (a: number): boolean => {
    for (const r of [0.5, 1, 1.5]) {
      const p = { x: s.pos.x + Math.sin(a) * r, z: s.pos.z + Math.cos(a) * r };
      const q = { x: p.x, z: p.z };
      resolveCircle(q, NPC_RADIUS, world.colliders, world.bounds);
      if (Math.hypot(q.x - p.x, q.z - p.z) > 1e-3) return false;
    }
    return true;
  };
  const firstOpen = (side: number): number => {
    for (let k = 1; k <= 11; k++) if (free(toGoal + side * k * (Math.PI / 12))) return k;
    return Infinity;
  };
  const kSame = firstOpen(s.detourSide);
  const kOther = fresh || kSame === Infinity ? firstOpen(-s.detourSide) : Infinity;
  if (kOther < kSame) s.detourSide = -s.detourSide;
  const k = Math.min(kSame, kOther);
  return k === Infinity ? toGoal + Math.PI : toGoal + s.detourSide * k * (Math.PI / 12);
}

const groupCache = new WeakMap<readonly NpcDef[], Map<string, string[]>>();

/**
 * Everyone who ever sits at a place, or sleeps at a tent, in id order: seat k of N is
 * theirs all night, so seats don't shuffle when someone joins or leaves.
 */
function placeGroups(defs: readonly NpcDef[]): Map<string, string[]> {
  let groups = groupCache.get(defs);
  if (groups) return groups;
  groups = new Map();
  for (const d of defs) {
    for (const e of d.schedule) {
      if (e.place === undefined || !(SEATED.has(e.activity) || e.activity === 'sleep')) continue;
      const key = `${e.activity === 'sleep' ? 'sleep' : 'seat'}:${e.place}`;
      const list = groups.get(key) ?? [];
      if (!list.includes(d.id)) list.push(d.id);
      groups.set(key, list);
    }
  }
  for (const list of groups.values()) list.sort();
  groupCache.set(defs, groups);
  return groups;
}

/** Seat around a place, or a sleeping spot beside a tent, pushed clear of obstacles. */
function fixedSpot(id: string, e: NpcScheduleEntry, world: NpcWorld, atPlace: Map<string, string[]>): NpcState['goal'] {
  const g = rawFixedSpot(id, e, world, atPlace);
  if (!g) return null;
  const p = { x: g.x, z: g.z };
  resolveCircle(p, NPC_RADIUS + 0.05, world.colliders, world.bounds);
  const place = world.places.get(e.place!)!;
  // A pushed seat still faces the centre.
  const yaw = e.activity === 'sleep' ? g.yaw : Math.atan2(p.x - place.x, p.z - place.z);
  return { x: p.x, z: p.z, yaw };
}

function rawFixedSpot(id: string, e: NpcScheduleEntry, world: NpcWorld, atPlace: Map<string, string[]>): NpcState['goal'] {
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
    dx = Math.sin(s.detourDir);
    dz = Math.cos(s.detourDir);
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
  // Close to its own spot an NPC stops making way, or two walkers with nearby goals
  // would hold each other off forever.
  if (dist > 1) {
    for (const o of all) if (o !== s && o.present && o.moving) push(o.pos.x, o.pos.z);
    if (player) push(player.x, player.z);
  }
  resolveCircle(s.pos, NPC_RADIUS, world.colliders, world.bounds);
  const mx = s.pos.x - before.x, mz = s.pos.z - before.z;
  const moved = Math.hypot(mx, mz);
  s.walked += moved;
  if (moved > 1e-4) s.yaw = Math.atan2(-mx, -mz);
  // Blocked (moved under a third of the step): head off along the smallest turn that
  // leads somewhere clear, for a second, then try the straight line again.
  if (moved < step * 0.35 && s.detour <= 0) {
    s.detour = 1;
    s.detourDir = clearHeading(s, Math.atan2(g.x - s.pos.x, g.z - s.pos.z), world, s.stuck === 0 && s.best === Infinity);
  }
  s.pos.y = world.terrain.heightAt(s.pos.x, s.pos.z);
}
