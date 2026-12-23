import type { Condition, QuestStateName } from '../content/schemas/conditions.ts';
import { parseFestivalTime } from '../content/time.ts';
import type { StageState } from './systems/lineup.ts';

/** The state conditions can ask about (plan §5.3). */
export interface ConditionView {
  flags: readonly string[];
  items: readonly string[];
  questState(id: string): QuestStateName;
  /** Festival seconds. */
  time: number;
  stage: Readonly<StageState>;
}

/** The one evaluator of the structured condition grammar (quests, item spawns, …). */
export function evaluate(c: Condition, v: ConditionView): boolean {
  if ('all' in c) return c.all.every((x) => evaluate(x, v));
  if ('any' in c) return c.any.some((x) => evaluate(x, v));
  if ('not' in c) return !evaluate(c.not, v);
  if ('flag' in c) return v.flags.includes(c.flag);
  if ('has_item' in c) return v.items.includes(c.has_item);
  if ('quest_state' in c) return Object.entries(c.quest_state).every(([id, state]) => v.questState(id) === state);
  // [from, to), like the lineup.
  if ('time_between' in c) return v.time >= parseFestivalTime(c.time_between[0]) && v.time < parseFestivalTime(c.time_between[1]);
  return v.stage.phase === 'act' && v.stage.act === c.act_playing;
}
