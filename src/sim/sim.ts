import { currentAct, type ActDef } from './systems/lineup.ts';
import { EventQueue } from '../core/events.ts';
import { clamp, type Vec3 } from '../core/math.ts';
import { Rng } from '../core/rng.ts';
import { FLAG_ID, type Ack, type Command, type CommandEnvelope, type CommandSource } from './commands.ts';
import type { SimEvent } from './events.ts';
import { createWorld, snapshot, type Snapshot, type WorldState } from './world.ts';
import { resolveCircle, type Bounds, type Collider } from './systems/collision.ts';
import { stepMovement, type MovementParams } from './systems/movement.ts';
import { createNpcStates, stepNpcs, type AreaDef, type DialogueWrites, type NpcDef, type NpcWorld, type PlaceDef } from './systems/npcs.ts';
import type { ConditionView } from './conditions.ts';
import { addItem, removeItem } from './systems/inventory.ts';
import { questState, stepQuests, visibleSpawns, type QuestDef } from './systems/quests.ts';
import type { Terrain } from './terrain.ts';
import type { SimSave } from './save.ts';
import { festivalTimeAt, jumpBy, rampTo, scaleAt } from './clock.ts';

/** Static world description the sim moves the player through. */
export interface SimWorldDef {
  terrain: Terrain;
  colliders: Collider[];
  bounds: Bounds;
  movement: MovementParams;
  playerRadius: number;
  npcs: readonly NpcDef[];
  /** Props NPCs can sit at, by id. */
  places: ReadonlyMap<string, PlaceDef>;
  /** Areas NPCs roam in (wander, dance, watchStage), by id. */
  areas?: ReadonlyMap<string, AreaDef>;
  /** Stage centre: watchers and dancers face it. */
  stage?: { x: number; z: number };
  /** Stage lineup, sorted by start (plan M6). */
  acts?: readonly ActDef[];
  /** Quests with their item spawns, and every known item id (plan M9). */
  quests?: readonly QuestDef[];
  items?: ReadonlySet<string>;
}

export interface SimOptions {
  seed: number | string;
  spawn: Vec3;
  spawnYaw?: number;
  /** Omitted: flat, unbounded ground with no obstacles (tests). */
  world?: SimWorldDef;
  clock?: { start: number; scale: number; maxScale: number };
  /** Accept debug commands (jumpTime, debugSpeed, teleport, debugFly). Dev builds and the cheat code; a server keeps this off. */
  debug?: boolean;
}

export const MAX_DEBUG_SPEED = 20;
/** Fly mode moves this many times faster than walking or running. */
export const FLY_SPEED = 4;
const MAX_FLY_HEIGHT = 400;
/** Look-at range for talking and picking things up, metres from the player. */
export const INTERACT_RANGE = 3;
/** The sim accepts a little more than the prompt shows (the NPC may have taken a step). */
const INTERACT_SLACK = 0.75;
/** A conversation ends by itself if the two end up this far apart (teleport, time jump). */
const TALK_LEAVE = 6;


const FLAT_WORLD: SimWorldDef = {
  terrain: { heightAt: () => 0, mudAt: () => 0 },
  colliders: [],
  bounds: { minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity },
  movement: { walkSpeed: 1.4, sprintSpeed: 3.5 },
  playerRadius: 0.3,
  npcs: [],
  places: new Map(),
};

const MAX_PITCH = (85 * Math.PI) / 180;

/**
 * The authoritative simulation. Pure: no DOM, three or Web Audio. Runs headless in Node.
 * Each tick: apply queued commands (also while paused), then advance systems (unless paused).
 */
export class Sim {
  readonly state: WorldState;
  readonly events = new EventQueue<SimEvent>();
  readonly rng: Rng;
  readonly world: SimWorldDef;
  private readonly maxScale: number;
  private debug: boolean;
  private readonly source: CommandSource;
  private prev: Snapshot;
  private curr: Snapshot;
  private readonly npcWorld: NpcWorld;
  /** Set by a time jump; NPCs teleport to their spots this tick. */
  private jumped = false;

  /** Accept debug commands from now on (the host's decision, not a command). */
  enableDebug(): void {
    this.debug = true;
  }

  constructor(options: SimOptions, source: CommandSource) {
    this.source = source;
    this.rng = new Rng(options.seed);
    this.world = options.world ?? FLAT_WORLD;
    const clock = options.clock ?? { start: 0, scale: 1, maxScale: 3600 };
    this.maxScale = clock.maxScale;
    this.debug = options.debug ?? false;
    this.state = createWorld(options.spawn, options.spawnYaw ?? 0, clock.start, clock.scale, createNpcStates(this.world.npcs));
    const w = this.world;
    this.npcWorld = { places: w.places, areas: w.areas ?? new Map(), terrain: w.terrain, colliders: w.colliders, bounds: w.bounds, stage: w.stage ?? null };
    this.placePlayer();
    this.placeNpcs(0, true);
    this.stepStory();
    this.curr = snapshot(this.state);
    this.prev = this.curr;
  }

  /** Snapshot before the last tick. */
  get previous(): Snapshot {
    return this.prev;
  }

  /** Snapshot after the last tick. */
  get current(): Snapshot {
    return this.curr;
  }

  tick(dt: number): void {
    for (const env of this.source.take()) this.apply(env);
    if (!this.state.paused) {
      this.state.simTime += dt;
      const p = this.state.player;
      // Talking: the player stands still (looking around is fine).
      if (p.talkingTo) p.intent = { forward: 0, right: 0, sprint: false, up: 0 };
      const m = this.world.movement;
      const f = p.speedFactor;
      const params = f === 1 ? m : { walkSpeed: m.walkSpeed * f, sprintSpeed: m.sprintSpeed * f };
      // Sub-steps no longer than the player radius, so fast movement can't tunnel through thin obstacles.
      const step = (p.intent.sprint ? params.sprintSpeed : params.walkSpeed) * dt;
      const n = Math.max(1, Math.ceil(step / this.world.playerRadius));
      if (p.flying) {
        // Fly mode: FLY_SPEED × faster, straight through everything, never below the ground.
        const fly = { walkSpeed: params.walkSpeed * FLY_SPEED, sprintSpeed: params.sprintSpeed * FLY_SPEED };
        stepMovement(p.pos, p.intent, p.yaw, dt, fly);
        p.pos.y += (p.intent.up ?? 0) * (p.intent.sprint ? fly.sprintSpeed : fly.walkSpeed) * dt;
        p.pos.y = Math.min(MAX_FLY_HEIGHT, Math.max(this.world.terrain.heightAt(p.pos.x, p.pos.z), p.pos.y));
      } else {
        for (let k = 0; k < n; k++) {
          stepMovement(p.pos, p.intent, p.yaw, dt / n, params);
          this.placePlayer();
        }
      }
    }
    // NPCs follow festival time (which a jump can move even while paused) and walk in sim time.
    this.placeNpcs(this.state.paused ? 0 : dt, this.jumped);
    this.jumped = false;
    this.stepStory();
    this.state.tick++;
    this.prev = this.curr;
    this.curr = snapshot(this.state);
  }

  private placeNpcs(dt: number, snap: boolean): void {
    const t = festivalTimeAt(this.state.clock, this.state.simTime);
    const before = this.state.stage;
    const stage = currentAct(this.world.acts ?? [], t);
    this.state.stage = stage;
    if (this.state.tick > 0 || dt > 0) {
      if (stage.phase !== before.phase || stage.act !== before.act) this.events.push({ type: 'stageChanged', stage: { ...stage } });
      if (stage.phase === 'act' && (before.phase !== 'act' || before.act !== stage.act)) this.events.push({ type: 'actStarted', act: stage.act! });
    }
    const p = this.state.player.pos;
    stepNpcs(this.state.npcs, this.world.npcs, this.npcWorld, t, dt, { snap, player: { x: p.x, z: p.z }, scale: scaleAt(this.state.clock, this.state.simTime), talkingTo: this.state.player.talkingTo });
    const talking = this.state.player.talkingTo;
    if (talking) {
      const n = this.state.npcs.find((x) => x.id === talking);
      if (!n || !n.present || Math.hypot(n.pos.x - p.x, n.pos.z - p.z) > TALK_LEAVE) this.endDialogue();
    }
  }

  /** Quests and the items lying around (plan M9); after commands, also while paused. */
  private stepStory(): void {
    const defs = this.world.quests ?? [];
    if (defs.length === 0) return;
    const w = this.state;
    for (const c of stepQuests(w.quests, defs, this.storyView())) {
      if (c.type === 'objective') this.events.push({ type: 'questObjective', quest: c.quest, objective: c.objective });
      else {
        this.events.push({ type: 'questDone', quest: c.quest });
        for (const a of c.actions) {
          if ('set_flag' in a) this.setFlag(a.set_flag);
          else if ('give' in a) this.gain(a.give, false);
          else this.lose(a.take);
        }
      }
    }
    this.placePickups();
  }

  /** What conditions see; reads the live state. */
  private storyView(): ConditionView {
    const w = this.state;
    return { flags: w.flags, items: w.items, questState: (id) => questState(w.quests, id), time: this.festivalTime, stage: w.stage };
  }

  private placePickups(): void {
    const w = this.state;
    w.pickups = visibleSpawns(this.world.quests ?? [], w.pickedUp, this.storyView()).map((s) => ({ id: s.id, item: s.item, pos: { x: s.x, y: this.world.terrain.heightAt(s.x, s.z), z: s.z } }));
  }

  /** What the current conversation partner's dialogue file can write. */
  private partnerWrites(): DialogueWrites | undefined {
    return this.world.npcs.find((d) => d.id === this.state.player.talkingTo)?.dialogue;
  }

  private setFlag(flag: string): void {
    if (this.state.flags.includes(flag)) return;
    this.state.flags.push(flag);
    this.state.flags.sort();
  }

  private gain(item: string, pickedUp: boolean): void {
    if (addItem(this.state.items, item)) this.events.push({ type: 'itemGained', item, pickedUp });
  }

  private lose(item: string): boolean {
    if (!removeItem(this.state.items, item)) return false;
    this.events.push({ type: 'itemLost', item });
    return true;
  }

  private endDialogue(): void {
    const npc = this.state.player.talkingTo;
    if (!npc) return;
    this.state.player.talkingTo = null;
    this.events.push({ type: 'dialogueEnded', npc });
  }

  /** The state to continue from later (plan M9b): plain JSON data that shares nothing with the sim. */
  save(): SimSave {
    const w = this.state;
    const pos = { ...w.player.pos };
    // Whoever saves while flying comes back on the ground below.
    if (w.player.flying) this.settle(pos);
    return {
      tick: w.tick,
      simTime: w.simTime,
      clock: { ...w.clock },
      player: { pos, yaw: w.player.yaw, pitch: w.player.pitch },
      npcs: w.npcs.map(({ talking: _, ...n }) => ({ ...n, pos: { ...n.pos }, goal: n.goal && { ...n.goal }, best: Number.isFinite(n.best) ? n.best : null })),
      flags: [...w.flags],
      quests: Object.fromEntries(Object.entries(w.quests).map(([id, q]) => [id, { ...q, objectives: this.world.quests!.find((d) => d.id === id)!.objectives.map((o) => o.id) }])),
      items: [...w.items],
      pickedUp: [...w.pickedUp],
      rng: this.rng.state,
    };
  }

  /**
   * Continue from a save (well-formed: the host checks its shape). Returns why it doesn't fit
   * this world, in which case nothing changed, or null. Pausing is left as it is; an open
   * conversation just stops, without an event. Emits nothing: nothing happened in the game.
   */
  restore(s: SimSave): string | null {
    const defs = this.world.quests ?? [];
    for (const [id, q] of Object.entries(s.quests)) {
      const def = defs.find((d) => d.id === id);
      if (!def) return `unknown quest ${id}`;
      if (def.objectives.map((o) => o.id).join() !== q.objectives.join()) return `quest ${id} has other objectives`;
      if (q.objective > def.objectives.length || (q.state === 'active' && q.objective === def.objectives.length)) return `quest ${id} has no objective ${q.objective}`;
    }
    const unknown = s.items.find((id) => !this.world.items?.has(id));
    if (unknown !== undefined) return `unknown item ${unknown}`;
    const spawns = new Set(defs.flatMap((d) => d.spawns.map((x) => x.id)));
    const gone = s.pickedUp.find((id) => !spawns.has(id));
    if (gone !== undefined) return `unknown spawn ${gone}`;
    const saved = new Map(s.npcs.map((n) => [n.id, n]));
    if (saved.size !== s.npcs.length || saved.size !== this.world.npcs.length || this.world.npcs.some((d) => !saved.has(d.id))) return 'other NPCs';
    if (s.clock.simTime > s.simTime || s.clock.scale0 > this.maxScale || s.clock.scale1 > this.maxScale) return 'invalid clock';

    const w = this.state;
    w.tick = s.tick;
    w.simTime = s.simTime;
    w.clock = { ...s.clock };
    w.npcs = this.world.npcs.map((d) => {
      const n = saved.get(d.id)!;
      return { ...n, pos: { ...n.pos }, goal: n.goal && { ...n.goal }, best: n.best ?? Infinity, talking: false };
    });
    const unique = (ids: readonly string[]) => [...new Set(ids)].sort();
    w.flags = unique(s.flags);
    w.items = unique(s.items);
    w.pickedUp = unique(s.pickedUp);
    w.quests = Object.fromEntries(Object.entries(s.quests).map(([id, q]) => [id, { state: q.state, objective: q.objective }]));
    this.rng.state = s.rng;
    const p = w.player;
    p.pos = { ...s.player.pos };
    // Normally already clear; moved only if something stands there now, so that rounding
    // doesn't make the restored sim drift from one that never stopped.
    const clear = { ...p.pos };
    this.settle(clear);
    if (Math.hypot(clear.x - p.pos.x, clear.y - p.pos.y, clear.z - p.pos.z) > 1e-6) p.pos = clear;
    p.yaw = s.player.yaw;
    p.pitch = clamp(s.player.pitch, -MAX_PITCH, MAX_PITCH);
    p.intent = { forward: 0, right: 0, sprint: false };
    p.speedFactor = 1;
    p.flying = false;
    p.talkingTo = null;
    this.jumped = false;
    w.stage = currentAct(this.world.acts ?? [], this.festivalTime);
    this.placePickups();
    this.curr = snapshot(w);
    this.prev = this.curr;
    return null;
  }

  /** Festival seconds now. */
  get festivalTime(): number {
    return festivalTimeAt(this.state.clock, this.state.simTime);
  }

  /** Collision, bounds and ground height for the player. */
  private placePlayer(): void {
    this.settle(this.state.player.pos);
  }

  private settle(p: Vec3): void {
    resolveCircle(p, this.world.playerRadius, this.world.colliders, this.world.bounds);
    p.y = this.world.terrain.heightAt(p.x, p.z);
  }

  private apply(env: CommandEnvelope): void {
    const ack = this.execute(env.id, env.cmd);
    this.events.push({ type: 'ack', ack });
  }

  private execute(id: number, cmd: Command): Ack {
    const p = this.state.player;
    switch (cmd.type) {
      case 'move': {
        if (![cmd.forward, cmd.right, cmd.yaw, cmd.pitch].every(Number.isFinite)) {
          return { id, status: 'rejected', reason: 'non-finite move values' };
        }
        // Accepted while paused too; it just produces no movement until unpaused.
        p.intent = { forward: clamp(cmd.forward, -1, 1), right: clamp(cmd.right, -1, 1), sprint: cmd.sprint, up: Number.isFinite(cmd.up) ? clamp(cmd.up!, -1, 1) : 0 };
        p.yaw = cmd.yaw;
        p.pitch = clamp(cmd.pitch, -MAX_PITCH, MAX_PITCH);
        return { id, status: 'applied' };
      }
      case 'debugSpeed':
        if (!this.debug) return { id, status: 'rejected', reason: 'debug commands are disabled' };
        if (!Number.isFinite(cmd.factor) || cmd.factor < 1 || cmd.factor > MAX_DEBUG_SPEED) return { id, status: 'rejected', reason: 'invalid speed factor' };
        p.speedFactor = cmd.factor;
        return { id, status: 'applied' };
      case 'debugFly':
        if (!this.debug) return { id, status: 'rejected', reason: 'debug commands are disabled' };
        p.flying = cmd.on;
        // Landing: back onto the ground, out of anything flown into.
        if (!cmd.on) this.placePlayer();
        return { id, status: 'applied' };
      case 'teleport':
        if (!this.debug) return { id, status: 'rejected', reason: 'debug commands are disabled' };
        if (![cmd.x, cmd.z, cmd.yaw].every(Number.isFinite)) return { id, status: 'rejected', reason: 'invalid position' };
        p.pos.x = cmd.x;
        p.pos.z = cmd.z;
        p.yaw = cmd.yaw;
        p.flying = false;
        this.placePlayer();
        this.endDialogue();
        return { id, status: 'applied' };
      case 'setPaused':
        if (this.state.paused !== cmd.paused) {
          this.state.paused = cmd.paused;
          this.events.push({ type: 'paused', paused: cmd.paused });
        }
        return { id, status: 'applied' };
      case 'setTimeScale': {
        if (!Number.isFinite(cmd.scale) || !Number.isFinite(cmd.rampSeconds) || cmd.scale < 0 || cmd.rampSeconds < 0) {
          return { id, status: 'rejected', reason: 'invalid time scale' };
        }
        this.state.clock = rampTo(this.state.clock, this.state.simTime, Math.min(cmd.scale, this.maxScale), cmd.rampSeconds);
        this.events.push({ type: 'clockAnchor', anchor: { ...this.state.clock } });
        return { id, status: 'applied' };
      }
      case 'jumpTime': {
        // Debug only: a client must not move the shared clock (review M5).
        if (!this.debug) return { id, status: 'rejected', reason: 'debug commands are disabled' };
        if (!Number.isFinite(cmd.seconds)) return { id, status: 'rejected', reason: 'invalid jump' };
        this.state.clock = jumpBy(this.state.clock, this.state.simTime, cmd.seconds);
        this.jumped = true;
        this.events.push({ type: 'clockAnchor', anchor: { ...this.state.clock } });
        return { id, status: 'applied' };
      }
      case 'interact': {
        if (p.talkingTo) return { id, status: 'rejected', reason: 'already talking' };
        const i = this.world.npcs.findIndex((d) => d.id === cmd.target);
        const n = this.state.npcs[i];
        if (i < 0 || !n) return { id, status: 'rejected', reason: 'unknown target' };
        if (!this.world.npcs[i]!.dialogue) return { id, status: 'rejected', reason: 'nothing to say' };
        if (!n.present || n.activity === 'sleep') return { id, status: 'rejected', reason: 'not available' };
        if (Math.hypot(n.pos.x - p.pos.x, n.pos.z - p.pos.z) > INTERACT_RANGE + INTERACT_SLACK) return { id, status: 'rejected', reason: 'too far' };
        p.talkingTo = n.id;
        p.intent = { forward: 0, right: 0, sprint: false, up: 0 };
        this.events.push({ type: 'dialogueStarted', npc: n.id });
        return { id, status: 'applied' };
      }
      case 'endDialogue':
        if (!p.talkingTo) return { id, status: 'rejected', reason: 'not talking' };
        this.endDialogue();
        return { id, status: 'applied' };
      case 'setFlag':
        // Only a conversation writes story state, and only what the partner's file can write.
        if (!p.talkingTo) return { id, status: 'rejected', reason: 'not talking' };
        if (typeof cmd.flag !== 'string' || !FLAG_ID.test(cmd.flag)) return { id, status: 'rejected', reason: 'invalid flag' };
        if (!this.partnerWrites()?.flags.has(cmd.flag)) return { id, status: 'rejected', reason: 'not in this dialogue' };
        this.setFlag(cmd.flag);
        return { id, status: 'applied' };
      case 'startQuest':
        if (!p.talkingTo) return { id, status: 'rejected', reason: 'not talking' };
        if (!this.world.quests?.some((q) => q.id === cmd.quest)) return { id, status: 'rejected', reason: 'unknown quest' };
        if (!this.partnerWrites()?.quests.has(cmd.quest)) return { id, status: 'rejected', reason: 'not in this dialogue' };
        if (questState(this.state.quests, cmd.quest) !== 'not_started') return { id, status: 'rejected', reason: 'already started' };
        this.state.quests[cmd.quest] = { state: 'active', objective: 0 };
        this.events.push({ type: 'questStarted', quest: cmd.quest });
        return { id, status: 'applied' };
      case 'giveItem':
        if (!p.talkingTo) return { id, status: 'rejected', reason: 'not talking' };
        if (!this.world.items?.has(cmd.item)) return { id, status: 'rejected', reason: 'unknown item' };
        if (!this.partnerWrites()?.gives.has(cmd.item)) return { id, status: 'rejected', reason: 'not in this dialogue' };
        this.gain(cmd.item, false);
        return { id, status: 'applied' };
      case 'takeItem':
        if (!p.talkingTo) return { id, status: 'rejected', reason: 'not talking' };
        if (!this.partnerWrites()?.takes.has(cmd.item)) return { id, status: 'rejected', reason: 'not in this dialogue' };
        if (!this.lose(cmd.item)) return { id, status: 'rejected', reason: 'not carried' };
        return { id, status: 'applied' };
      case 'pickUp': {
        if (p.talkingTo) return { id, status: 'rejected', reason: 'talking' };
        const s = this.state.pickups.find((x) => x.id === cmd.spawn);
        if (!s) return { id, status: 'rejected', reason: 'nothing there' };
        if (Math.hypot(s.pos.x - p.pos.x, s.pos.y - p.pos.y, s.pos.z - p.pos.z) > INTERACT_RANGE + INTERACT_SLACK) return { id, status: 'rejected', reason: 'too far' };
        // Gone at once, so a second pickUp in this tick finds nothing.
        this.state.pickups = this.state.pickups.filter((x) => x !== s);
        addItem(this.state.pickedUp, s.id);
        this.gain(s.item, true);
        return { id, status: 'applied' };
      }
    }
  }
}
