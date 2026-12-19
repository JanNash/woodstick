import { EventQueue } from '../core/events.ts';
import { clamp, type Vec3 } from '../core/math.ts';
import { Rng } from '../core/rng.ts';
import type { Ack, Command, CommandEnvelope, CommandSource } from './commands.ts';
import type { SimEvent } from './events.ts';
import { createWorld, snapshot, type Snapshot, type WorldState } from './world.ts';

export interface SimOptions {
  seed: number | string;
  spawn: Vec3;
  spawnYaw?: number;
}

const MAX_PITCH = (85 * Math.PI) / 180;

/**
 * The authoritative simulation. Pure: no DOM, three or Web Audio. Runs headless in Node.
 * Each tick: apply queued commands (also while paused), then advance systems (unless paused).
 */
export class Sim {
  readonly state: WorldState;
  readonly events = new EventQueue<SimEvent>();
  readonly rng: Rng;
  private readonly source: CommandSource;
  private prev: Snapshot;
  private curr: Snapshot;

  constructor(options: SimOptions, source: CommandSource) {
    this.source = source;
    this.rng = new Rng(options.seed);
    this.state = createWorld(options.spawn, options.spawnYaw ?? 0);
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
      // Systems (movement, clock, NPCs, …) are added in later milestones.
    }
    this.state.tick++;
    this.prev = this.curr;
    this.curr = snapshot(this.state);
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
        p.intent = { forward: clamp(cmd.forward, -1, 1), right: clamp(cmd.right, -1, 1), sprint: cmd.sprint };
        p.yaw = cmd.yaw;
        p.pitch = clamp(cmd.pitch, -MAX_PITCH, MAX_PITCH);
        return { id, status: 'applied' };
      }
      case 'setPaused':
        if (this.state.paused !== cmd.paused) {
          this.state.paused = cmd.paused;
          this.events.push({ type: 'paused', paused: cmd.paused });
        }
        return { id, status: 'applied' };
      case 'interact':
      case 'dialogueChoice':
        return { id, status: 'rejected', reason: `${cmd.type} not implemented yet` };
    }
  }
}
