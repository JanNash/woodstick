import { execFileSync } from 'node:child_process';

/** Generated placeholder audio must exist for the content tests (review A5); this is a no-op when up to date. */
export default function setup(): void {
  execFileSync(process.execPath, ['tools/gen-placeholder-audio.ts'], { stdio: 'inherit' });
}
