import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadContent, type LoadOptions, type LoadResult } from '../src/content/loader.ts';

export const MODS_ROOT = fileURLToPath(new URL('../public/mods/', import.meta.url));

/** The browser loader's code path, with fs instead of fetch. */
export function loadContentFromDisk(overrides: Partial<LoadOptions> = {}): Promise<LoadResult> {
  return loadContent({
    modsRoot: MODS_ROOT,
    fetchText: (p) => readFile(p, 'utf8'),
    fileExists: (p) => access(p).then(() => true, () => false),
    ...overrides,
  });
}
