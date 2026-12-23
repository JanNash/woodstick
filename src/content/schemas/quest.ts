import { z } from 'zod';
import { Color, Id, XZ } from './common.ts';
import { ConditionSchema } from './conditions.ts';

export const QuestActionSchema = z.union([
  z.strictObject({ set_flag: Id }),
  z.strictObject({ give: Id }),
  z.strictObject({ take: Id }),
]);

/** <pack>/quests/*.yaml */
export const QuestSchema = z.strictObject({
  id: Id,
  title: z.string().min(1),
  summary: z.string().min(1),
  /** NPC id. */
  giver: Id,
  objectives: z.array(z.strictObject({ id: Id, text: z.string().min(1), complete_when: ConditionSchema })).min(1),
  on_complete: z.array(QuestActionSchema).default([]),
  spawns: z.array(z.strictObject({ id: Id, item: Id, at: XZ, while: ConditionSchema })).default([])
    .describe('Items lying in the world while their condition holds. Each spawn can be picked up once and never comes back; to offer the item again, add a second spawn with its own id.'),
});
export type Quest = z.infer<typeof QuestSchema>;

/** <pack>/items.yaml */
export const ItemSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  model: z.enum(['small_box', 'bottle', 'flower', 'disc']),
  color: Color,
});
export const ItemsFileSchema = z.array(ItemSchema);
export type Item = z.infer<typeof ItemSchema>;
