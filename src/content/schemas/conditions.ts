import { z } from 'zod';
import { FestivalTime, Id } from './common.ts';

/**
 * Structured condition grammar (plan §5.3). Exactly one operator per object, so a typo
 * in an operator is an "Unknown field" error, not a silently false condition.
 */
export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { flag: string }
  | { has_item: string }
  | { quest_state: Record<string, QuestStateName> }
  | { time_between: [string, string] }
  | { act_playing: string };

export const QuestStateName = z.enum(['not_started', 'active', 'done', 'failed']);
export type QuestStateName = z.infer<typeof QuestStateName>;

export const OPERATORS = ['all', 'any', 'not', 'flag', 'has_item', 'quest_state', 'time_between', 'act_playing'] as const;

export const ConditionSchema: z.ZodType<Condition> = z
  .strictObject({
    get all() { return z.array(ConditionSchema).min(1).optional(); },
    get any() { return z.array(ConditionSchema).min(1).optional(); },
    get not() { return ConditionSchema.optional(); },
    flag: Id.optional(),
    has_item: Id.optional(),
    quest_state: z.record(Id, QuestStateName).optional(),
    time_between: z.tuple([FestivalTime, FestivalTime]).optional(),
    act_playing: Id.optional(),
  })
  .refine((o) => Object.keys(o).length === 1, {
    message: `A condition needs exactly one operator (${OPERATORS.join(', ')})`,
  })
  .refine((o) => !('quest_state' in o) || Object.keys(o.quest_state ?? {}).length === 1, {
    message: 'quest_state checks exactly one quest, e.g. { quest_state: { lost_harmonica: active } }',
  }) as unknown as z.ZodType<Condition>;
