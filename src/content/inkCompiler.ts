import { Compiler } from 'inkjs/full';
import type { ContentError } from './errors.ts';
import { FLAG_ID } from '../sim/commands.ts';

/**
 * Read-only game-state queries available to Ink (plan §5.1). The loader prepends these
 * declarations, so writers never type them. Writes happen through tags only.
 */
export const INK_EXTERNALS = [
  'quest_state(id)',
  'has_item(id)',
  'flag(id)',
  'hour()',
  'is_night()',
  'current_act()',
  'npc_name(id)',
] as const;

/** Tags dialogue may use (plan §5): presentation (speaker) and state writes (the rest). */
export const INK_TAGS = ['speaker', 'flag', 'quest', 'give', 'take'] as const;

const PRELUDE = INK_EXTERNALS.map((sig) => `EXTERNAL ${sig}`).join('\n') + '\n';
const PRELUDE_LINES = INK_EXTERNALS.length;
const START_KNOT = /^\s*={2,}\s*start\s*={0,}\s*$/m;

export interface InkCompileResult {
  json?: string;
  errors: ContentError[];
}

/** `# quest: start lost_harmonica` */
export const QUEST_TAG = /^start\s+([a-z0-9][a-z0-9_.-]*)$/;
const QUEST_STATES = ['not_started', 'active', 'done', 'failed'];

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

/** Compile one NPC dialogue file. Line numbers in errors refer to the author's file. */
export function compileInk(source: string, pack: string, file: string): InkCompileResult {
  const errors: ContentError[] = [];
  const messages: string[] = [];
  const compiler = new Compiler(PRELUDE + source, null);
  let json: string | undefined;
  try {
    json = compiler.Compile().ToJson() ?? undefined;
  } catch {
    // Errors are collected below.
  }
  messages.push(...compiler.errors);
  for (const msg of messages) {
    const m = /^(?:ERROR: )?(?:'[^']*' )?line (\d+): (.*)$/s.exec(msg);
    if (m) {
      const line = Number(m[1]) - PRELUDE_LINES;
      const e: ContentError = { pack, file, message: `Ink: ${m[2]!.trim()}` };
      if (line >= 1) e.line = line;
      errors.push(e);
    } else {
      errors.push({ pack, file, message: `Ink: ${msg.replace(/^ERROR: /, '')}` });
    }
  }
  // INCLUDE would need a file handler; content from included files would silently go missing.
  source.split('\n').forEach((text, i) => {
    if (/^\s*INCLUDE\b/.test(text)) errors.push({ pack, file, line: i + 1, message: "Ink: INCLUDE isn't supported (one dialogue file per NPC)" });
  });
  // Tags: a typo would otherwise silently do nothing at runtime.
  source.split('\n').forEach((text, i) => {
    const code = text.replace(/\/\/.*$/, '');
    // Ink starts a tag at any unescaped '#', whatever follows it.
    for (const m of code.matchAll(/(?<!\\)#\s*([^\s:#\]]*)\s*(:?)([^#\]]*)/g)) {
      const [, name = '', colon, value = ''] = m;
      if (!(INK_TAGS as readonly string[]).includes(name) || colon !== ':') {
        errors.push({ pack, file, line: i + 1, message: `Ink: unknown tag "#${name}" (use ${INK_TAGS.map((t) => `# ${t}:`).join(', ')}; write \\# for a literal #)` });
      } else if (name === 'flag' && !FLAG_ID.test(value.trim())) {
        errors.push({ pack, file, line: i + 1, message: `Ink: flag "${value.trim()}" must be lowercase letters, digits and _` });
      } else if (name === 'quest' && !QUEST_TAG.test(value.trim())) {
        errors.push({ pack, file, line: i + 1, message: `Ink: quest tag "${value.trim()}" must be "start <quest id>"` });
      } else if ((name === 'give' || name === 'take') && !value.trim()) {
        errors.push({ pack, file, line: i + 1, message: `Ink: "# ${name}:" needs an item id` });
      }
    }
    // A misspelt state would silently never match.
    for (const m of code.matchAll(/quest_state\([^)]*\)\s*[!=]=\s*"([^"]*)"|"([^"]*)"\s*[!=]=\s*quest_state\(/g)) {
      const state = m[1] ?? m[2]!;
      if (!QUEST_STATES.includes(state)) errors.push({ pack, file, line: i + 1, message: `Ink: unknown quest state "${state}" (${QUEST_STATES.join(', ')})` });
    }
  });
  if (!START_KNOT.test(source)) errors.push({ pack, file, message: 'Ink: missing the "=== start ===" knot (the entry point)' });
  return errors.length > 0 ? { errors } : { json, errors };
}
