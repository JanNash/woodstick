/** Writes JSON Schemas for editor autocompletion to public/mods/_schemas/ (gitignored, generated). */
import { mkdir, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { JSON_SCHEMAS } from '../src/content/schemas/index.ts';
import { MODS_ROOT } from './nodeContent.ts';

const dir = `${MODS_ROOT}_schemas/`;
await mkdir(dir, { recursive: true });
for (const [name, schema] of Object.entries(JSON_SCHEMAS)) {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any', cycles: 'ref' });
  await writeFile(`${dir}${name}.json`, JSON.stringify(json, null, 2) + '\n');
}
console.log(`Wrote ${Object.keys(JSON_SCHEMAS).length} JSON Schemas to public/mods/_schemas/`);
