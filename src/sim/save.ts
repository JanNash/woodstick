import type { Vec3 } from '../core/math.ts';
import type { RngState } from '../core/rng.ts';
import type { ClockAnchor } from './clock.ts';
import type { NpcState } from './systems/npcs.ts';
import type { QuestProgress } from './systems/quests.ts';

/** `best` is Infinity until an NPC starts walking, which JSON can't hold: null here. */
export type SavedNpc = Omit<NpcState, 'best' | 'talking'> & { best: number | null };

/** With the quest's objective ids at the time, so a changed quest is noticed (review 8). */
export type SavedQuest = QuestProgress & { objectives: string[] };

/**
 * Everything the sim needs to go on where it left off (plan M9b). Plain JSON data. Left out:
 * what is derived each tick (stage, pickups), what belongs to the moment (held keys, pause,
 * an open conversation) and the debug modes.
 */
export interface SimSave {
  tick: number;
  simTime: number;
  clock: ClockAnchor;
  player: { pos: Vec3; yaw: number; pitch: number };
  npcs: SavedNpc[];
  flags: string[];
  quests: Record<string, SavedQuest>;
  items: string[];
  pickedUp: string[];
  rng: RngState;
}
