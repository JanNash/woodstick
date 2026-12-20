import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Real performer names (docs/history.md). Mod files are served as-is, so only the parody
// display names in names.yaml may stand in for them (CLAUDE.md).
const REAL = /santana|keef hartley|incredible string band|canned heat|grateful dead|creedence|joplin|family stone|jefferson airplane|joan baez|hendrix|crosby|cocker|john sebastian|country joe|richie havens|arlo guthrie|ravi shankar/i;

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });

describe('real band names', () => {
  it('appear in no mod text file except names.yaml', () => {
    const hits = files('public/mods')
      .filter((p) => /\.(ya?ml|ink|json|txt|md)$/.test(p) && !p.endsWith('names.yaml'))
      .filter((p) => REAL.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
  });
});
