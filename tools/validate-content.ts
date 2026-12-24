/**
 * npm run validate [-- --commercial] [-- path/to/my-mod/ ...]
 * Validates every enabled pack with the same loader the game uses, then again with the
 * example mod. Given pack folders, it validates those on top of the enabled packs instead.
 * Exit code 1 on errors.
 */
import { resolve } from 'node:path';
import { formatError } from '../src/content/errors.ts';
import { exampleMod, loadContentFromDisk } from './nodeContent.ts';

const args = process.argv.slice(2);
const unknown = args.filter((a) => a.startsWith('--') && a !== '--commercial');
if (unknown.length > 0) {
  console.error(`Unknown option ${unknown.join(', ')} (use --commercial or pack folders)`);
  process.exit(1);
}
const commercial = args.includes('--commercial');
const own = args.filter((a) => !a.startsWith('--')).map((a) => `${resolve(a)}/`);

async function check(extraPacks: string[]): Promise<boolean> {
  const { registry, errors } = await loadContentFromDisk({ commercial, extraPacks });
  for (const line of registry.overrides) console.log(`  · ${line}`);
  if (errors.length > 0) {
    console.error(`\n✖ ${errors.length} content problem${errors.length === 1 ? '' : 's'}:\n`);
    for (const e of errors) console.error(`  ${formatError(e)}`);
    return false;
  }
  const packs = registry.packs.map((p) => `${p.id}@${p.version}`).join(', ');
  console.log(`✔ Content valid (${packs}): ${registry.npcs.length} NPCs, ${registry.quests.length} quests, ${registry.acts.length} acts, ${registry.audio.length} audio entries, ${registry.compiledDialogue.size} dialogue files.`);
  return true;
}

let ok = await check(own);
const example = await exampleMod();
if (ok && own.length === 0 && example.length > 0) ok = await check(example);
if (!ok) process.exit(1);
