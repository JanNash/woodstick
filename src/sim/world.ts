import { copyVec3, type Vec3 } from '../core/math.ts';
import { createAnchor, festivalTimeAt, type ClockAnchor } from './clock.ts';
import type { NpcState } from './systems/npcs.ts';
import type { StageState } from './systems/lineup.ts';

export interface MoveIntent {
  forward: number;
  right: number;
  sprint: boolean;
  /** Fly mode only: −1 down … 1 up. */
  up?: number;
}

export interface PlayerState {
  pos: Vec3;
  /** Radians; 0 looks along -Z, positive turns left (counter-clockwise seen from above). */
  yaw: number;
  pitch: number;
  intent: MoveIntent;
  /** Debug speed multiplier (1 unless a dev build changed it). */
  speedFactor: number;
  /** Debug fly mode: no collisions or ground, moves up and down (dev builds only). */
  flying: boolean;
  /** NPC the player is talking to (plan M8): the player stands still while it's set. */
  talkingTo: string | null;
}

/** Authoritative sim state. Plain data only, so it can be snapshotted and sent over a network. */
export interface WorldState {
  tick: number;
  /** Seconds of sim time (advances only while not paused). */
  simTime: number;
  paused: boolean;
  player: PlayerState;
  clock: ClockAnchor;
  npcs: NpcState[];
  /** What the stage is doing now (plan M6); derived from festival time each tick. */
  stage: StageState;
  /** Story flags set by dialogue tags (`# flag: f`), sorted. */
  flags: string[];
}

/** Read-only view handed to presentation. Always a copy: never aliases live state. */
export type Snapshot = Readonly<{
  tick: number;
  simTime: number;
  paused: boolean;
  player: Readonly<{ pos: Readonly<Vec3>; yaw: number; pitch: number; speedFactor: number; flying: boolean; talkingTo: string | null }>;
  clock: Readonly<ClockAnchor>;
  npcs: readonly Readonly<NpcState>[];
  stage: Readonly<StageState>;
  flags: readonly string[];
  /** Festival seconds at simTime. */
  festivalTime: number;
}>;

export function createWorld(spawn: Vec3, yaw = 0, festivalStart = 0, scale = 1, npcs: NpcState[] = []): WorldState {
  return {
    tick: 0,
    simTime: 0,
    paused: false,
    clock: createAnchor(festivalStart, 0, scale),
    npcs,
    stage: { phase: 'closed', act: null, prev: null },
    flags: [],
    player: { pos: copyVec3(spawn), yaw, pitch: 0, intent: { forward: 0, right: 0, sprint: false }, speedFactor: 1, flying: false, talkingTo: null },
  };
}

export function snapshot(w: WorldState): Snapshot {
  return {
    tick: w.tick,
    simTime: w.simTime,
    paused: w.paused,
    player: { pos: copyVec3(w.player.pos), yaw: w.player.yaw, pitch: w.player.pitch, speedFactor: w.player.speedFactor, flying: w.player.flying, talkingTo: w.player.talkingTo },
    clock: { ...w.clock },
    npcs: w.npcs.map((n) => ({ ...n, pos: copyVec3(n.pos), goal: n.goal && { ...n.goal } })),
    stage: { ...w.stage },
    flags: [...w.flags],
    festivalTime: festivalTimeAt(w.clock, w.simTime),
  };
}
