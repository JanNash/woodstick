import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileNotFound } from '../src/content/errors.ts';
import { loadContent, type LoadOptions, type LoadResult } from '../src/content/loader.ts';

export const MODS_ROOT = fileURLToPath(new URL('../public/mods/', import.meta.url));

/** Ships with the game but is off (not in index.json); the tools and tests still cover it. */
const EXAMPLE_MOD = 'example-mod';

/** The example mod as an extra pack, or nothing if index.json already loads it. */
export async function exampleMod(): Promise<string[]> {
  const index = JSON.parse(await readFile(`${MODS_ROOT}index.json`, 'utf8')) as { packs: string[] };
  return index.packs.includes(EXAMPLE_MOD) ? [] : [`${MODS_ROOT}${EXAMPLE_MOD}/`];
}

/** The browser loader's code path, with fs instead of fetch. */
export function loadContentFromDisk(overrides: Partial<LoadOptions> = {}): Promise<LoadResult> {
  return loadContent({
    modsRoot: MODS_ROOT,
    fetchText: (p) =>
      readFile(p, 'utf8').catch((e: NodeJS.ErrnoException) => {
        throw e.code === 'ENOENT' ? new FileNotFound(p) : e;
      }),
    fileExists: (p) => access(p).then(() => true, () => false),
    ...overrides,
  });
}
