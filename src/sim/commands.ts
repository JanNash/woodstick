/**
 * All player input becomes Commands pushed through a CommandSink. Only the sim mutates
 * state. LocalSink feeds the local sim; a NetSink will send to the server later.
 */
export type Command =
  /** Held movement intent, applied every tick until replaced. forward/right in [-1, 1]. */
  | { type: 'move'; forward: number; right: number; sprint: boolean; yaw: number; pitch: number; up?: number }
  /** Start talking to an NPC (looked at, within INTERACT_RANGE). */
  | { type: 'interact'; target: string }
  /** Leave the conversation. */
  | { type: 'endDialogue' }
  /** A dialogue `# flag: f` tag (Ink writes state through tags only, plan §5). */
  | { type: 'setFlag'; flag: string }
  /** A dialogue `# quest: start q` tag. */
  | { type: 'startQuest'; quest: string }
  /** Dialogue `# give: item` / `# take: item` tags: into and out of the player's pockets. */
  | { type: 'giveItem'; item: string }
  | { type: 'takeItem'; item: string }
  /** Pick up an item lying in the world (its spawn id; looked at, within INTERACT_RANGE). */
  | { type: 'pickUp'; spawn: string }
  | { type: 'setPaused'; paused: boolean }
  /** Change the festival time scale, ramped over rampSeconds of sim time (0 = instant). */
  | { type: 'setTimeScale'; scale: number; rampSeconds: number }
  /** Debug: move festival time (e.g. "T" = +3600). Dev builds only; the sim rejects it otherwise. */
  | { type: 'jumpTime'; seconds: number }
  /** Debug: multiply walking and running speed (dev builds only; the sim rejects it otherwise). */
  | { type: 'debugSpeed'; factor: number }
  /** Debug: put the player at (x, z) facing yaw (the F3 checklist's "Go"; dev builds only). */
  | { type: 'teleport'; x: number; z: number; yaw: number }
  /** Debug: fly mode on/off (dev builds only). */
  | { type: 'debugFly'; on: boolean };

export type CommandType = Command['type'];

/** Valid story flag names (setFlag; checked again when Ink is compiled). */
export const FLAG_ID = /^[a-z0-9_]{1,64}$/;

export interface CommandEnvelope {
  id: number;
  cmd: Command;
}

export type Ack =
  | { id: number; status: 'applied' }
  | { id: number; status: 'rejected'; reason: string };

export interface CommandSink {
  /** Queue a command for the next tick. Returns its id; an Ack with that id always follows. */
  push(cmd: Command): number;
}

export interface CommandSource {
  /** Take every queued command, oldest first. */
  take(): CommandEnvelope[];
}

export class LocalSink implements CommandSink, CommandSource {
  private nextId = 1;
  private queue: CommandEnvelope[] = [];

  push(cmd: Command): number {
    const id = this.nextId++;
    this.queue.push({ id, cmd });
    return id;
  }

  take(): CommandEnvelope[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }
}
