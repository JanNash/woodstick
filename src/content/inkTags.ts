import type { DialogueWrites } from '../sim/systems/npcs.ts';

/** Reads tags straight from Ink source, without the Ink compiler (the sim's setup uses this too). */

/** `# quest: start lost_harmonica` */
export const QUEST_TAG = /^start\s+([a-z0-9][a-z0-9_.-]*)$/;

export interface InkRef {
  kind: 'quest' | 'item' | 'npc';
  id: string;
  /** 1-based line in the author's file. */
  line: number;
}

/** Ids a dialogue file names in tags and in string literals passed to externals (ids in variables aren't checked). */
export function inkReferences(source: string): InkRef[] {
  const refs: InkRef[] = [];
  source.split('\n').forEach((text, i) => {
    const code = text.replace(/\/\/.*$/, '');
    const add = (kind: InkRef['kind'], id: string | undefined) => { if (id) refs.push({ kind, id, line: i + 1 }); };
    for (const m of code.matchAll(/(?<!\\)#\s*(quest|give|take|speaker)\s*:([^#\]]*)/g)) {
      const value = m[2]!.trim();
      if (m[1] === 'quest') add('quest', QUEST_TAG.exec(value)?.[1]);
      else add(m[1] === 'speaker' ? 'npc' : 'item', value);
    }
    for (const m of code.matchAll(/\b(quest_state|has_item|npc_name)\(\s*"([^"]*)"\s*\)/g)) {
      add(m[1] === 'quest_state' ? 'quest' : m[1] === 'has_item' ? 'item' : 'npc', m[2]);
    }
  });
  return refs;
}

/**
 * Everything a dialogue file can write to the game. Validation only allows literal tag
 * values, so the source tells it all.
 */
export function inkWrites(source: string): DialogueWrites {
  const w = { flags: new Set<string>(), quests: new Set<string>(), gives: new Set<string>(), takes: new Set<string>() };
  for (const text of source.split('\n')) {
    const code = text.replace(/\/\/.*$/, '');
    for (const m of code.matchAll(/(?<!\\)#\s*(flag|quest|give|take)\s*:([^#\]]*)/g)) {
      const value = m[2]!.trim();
      if (!value) continue;
      if (m[1] === 'flag') w.flags.add(value);
      else if (m[1] === 'give') w.gives.add(value);
      else if (m[1] === 'take') w.takes.add(value);
      else {
        const quest = QUEST_TAG.exec(value)?.[1];
        if (quest) w.quests.add(quest);
      }
    }
  }
  return w;
}
