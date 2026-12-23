import type { Ack } from './commands.ts';
import type { ClockAnchor } from './clock.ts';
import type { StageState } from './systems/lineup.ts';

export type SimEvent =
  | { type: 'ack'; ack: Ack }
  | { type: 'paused'; paused: boolean }
  /** Emitted on every clock change; the unit the server will broadcast later (§9). */
  | { type: 'clockAnchor'; anchor: ClockAnchor }
  /** The stage changed phase or act (once per tick, however many boundaries a tick crossed). */
  | { type: 'stageChanged'; stage: StageState }
  /** An act started; a tick that skips several acts reports only the last (plan §1 rule 4). */
  | { type: 'actStarted'; act: string }
  /** The player started or stopped talking to an NPC (plan M8). */
  | { type: 'dialogueStarted'; npc: string }
  | { type: 'dialogueEnded'; npc: string }
  /** Quests and items (plan M9). `objective` is the one to do next. */
  | { type: 'questStarted'; quest: string }
  | { type: 'questObjective'; quest: string; objective: string }
  | { type: 'questDone'; quest: string }
  | { type: 'itemGained'; item: string; pickedUp: boolean }
  | { type: 'itemLost'; item: string };
