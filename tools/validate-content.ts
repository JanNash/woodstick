/**
 * npm run validate [-- --commercial]
 * Validates every enabled pack with the same loader the game uses. Exit code 1 on errors.
 */
import { formatError } from '../src/content/errors.ts';
import { loadContentFromDisk } from './nodeContent.ts';

const commercial = process.argv.includes('--commercial');
const { registry, errors } = await loadContentFromDisk({ commercial });

for (const line of registry.overrides) console.log(`  · ${line}`);
if (errors.length > 0) {
  console.error(`\n✖ ${errors.length} content problem${errors.length === 1 ? '' : 's'}:\n`);
  for (const e of errors) console.error(`  ${formatError(e)}`);
  process.exit(1);
}
const packs = registry.packs.map((p) => `${p.id}@${p.version}`).join(', ');
console.log(`✔ Content valid (${packs}): ${registry.npcs.length} NPCs, ${registry.quests.length} quests, ${registry.acts.length} acts, ${registry.audio.length} audio entries, ${registry.compiledDialogue.size} dialogue files.`);
