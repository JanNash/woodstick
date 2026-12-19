import type { z } from 'zod';
import { joinPath, type ContentError } from './errors.ts';

/**
 * Zod issues → ContentErrors with our wording: "Required" for missing keys and
 * "Unknown field" (one error per key, path including the key) for unrecognised keys.
 */
export function issuesToErrors(pack: string, file: string, issues: readonly z.core.$ZodIssue[], basePath: readonly PropertyKey[] = []): ContentError[] {
  const out: ContentError[] = [];
  for (const issue of issues) {
    const path = [...basePath, ...issue.path];
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) out.push({ pack, file, path: joinPath([...path, key]), message: 'Unknown field' });
    } else if (issue.code === 'invalid_type' && issue.input === undefined) {
      out.push({ pack, file, path: joinPath(path), message: 'Required' });
    } else {
      out.push({ pack, file, path: joinPath(path), message: issue.message });
    }
  }
  return out;
}

export function validate<S extends z.ZodType>(schema: S, data: unknown, pack: string, file: string, basePath: readonly PropertyKey[] = []):
  { ok: true; value: z.output<S> } | { ok: false; errors: ContentError[] } {
  const r = schema.safeParse(data, { reportInput: true });
  return r.success ? { ok: true, value: r.data } : { ok: false, errors: issuesToErrors(pack, file, r.error.issues, basePath) };
}
