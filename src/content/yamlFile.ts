import { parseDocument } from 'yaml';
import type { ContentError } from './errors.ts';

/** Parse YAML; syntax errors carry line numbers. */
export function parseYaml(text: string, pack: string, file: string): { ok: true; data: unknown } | { ok: false; errors: ContentError[] } {
  const doc = parseDocument(text, { prettyErrors: true, uniqueKeys: true });
  if (doc.errors.length > 0) {
    return {
      ok: false,
      errors: doc.errors.map((e) => {
        const err: ContentError = { pack, file, message: `YAML: ${(e.message.split('\n')[0] ?? '').replace(/ at line \d+, column \d+:?$/, '')}` };
        const line = e.linePos?.[0]?.line;
        if (line !== undefined) err.line = line;
        return err;
      }),
    };
  }
  return { ok: true, data: doc.toJS() };
}
