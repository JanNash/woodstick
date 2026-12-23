import type { Condition, QuestStateName } from '../../content/schemas/conditions.ts';
import { evaluate, type ConditionView } from '../conditions.ts';

export type QuestAction = { set_flag: string } | { give: string } | { take: string };

/** An item lying in the world while its condition holds, until someone picks it up. */
export interface SpawnDef {
  id: string;
  item: string;
  x: number;
  z: number;
  while: Condition;
}

export interface QuestDef {
  id: string;
  objectives: readonly { id: string; complete_when: Condition }[];
  on_complete: readonly QuestAction[];
  spawns: readonly SpawnDef[];
}

/** Progress of a started quest. A quest without an entry is not_started. */
export interface QuestProgress {
  state: Exclude<QuestStateName, 'not_started'>;
  /** Index of the current objective (the number of objectives once done). */
  objective: number;
}

export type QuestLog = Record<string, QuestProgress>;

export const questState = (log: Readonly<QuestLog>, id: string): QuestStateName => (Object.hasOwn(log, id) ? log[id]!.state : 'not_started');

export type QuestChange = { quest: string } & ({ type: 'objective'; objective: string } | { type: 'done'; actions: readonly QuestAction[] });

/**
 * Advance active quests: objectives complete in order, several at once if their conditions
 * already hold; after the last one the quest is done. Returns what changed, in order; the
 * sim applies the actions, and quests waiting for those move on in the next tick.
 */
export function stepQuests(log: QuestLog, defs: readonly QuestDef[], view: ConditionView): QuestChange[] {
  const out: QuestChange[] = [];
  for (const q of defs) {
    const p = Object.hasOwn(log, q.id) ? log[q.id] : undefined;
    if (p?.state !== 'active') continue;
    const before = p.objective;
    while (p.objective < q.objectives.length && evaluate(q.objectives[p.objective]!.complete_when, view)) p.objective++;
    if (p.objective >= q.objectives.length) {
      p.state = 'done';
      out.push({ type: 'done', quest: q.id, actions: q.on_complete });
    } else if (p.objective !== before) out.push({ type: 'objective', quest: q.id, objective: q.objectives[p.objective]!.id });
  }
  return out;
}

/** Spawns lying in the world now: condition true and not picked up before. */
export function visibleSpawns(defs: readonly QuestDef[], pickedUp: readonly string[], view: ConditionView): SpawnDef[] {
  return defs.flatMap((q) => q.spawns.filter((s) => !pickedUp.includes(s.id) && evaluate(s.while, view)));
}
