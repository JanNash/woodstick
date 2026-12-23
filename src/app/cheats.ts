/**
 * The cheat code unlocks the development features (flying, fast walking, clock keys, …) in
 * the live game; development builds have them unlocked from the start (plan §0.28).
 *
 * New features of this kind: wrap their setup in `cheats.whenUnlocked(() => { … })` and mark
 * their keys `cheat: true` in keyHelp.ts.
 *
 * This is a lock for fun, not security: everything runs in the player's browser. Only the
 * code's hash is in the source, so reading the repository doesn't give it away. To change
 * the code (lower-case letters and digits only here; players may type it in any case, with
 * spaces or punctuation):
 *   printf '%s' 'thenewcode' | shasum -a 256
 */
const CODE_SHA256 = '97fe6857cb9e2df1d1a0633bcdc417d59d60f64a4a8e79d3912c987d9c63e4c0';
const STORE_KEY = 'woodstick.cheats';

export const normalizeCode = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');

export async function hashCode(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizeCode(text)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class Cheats {
  private readonly waiting: (() => void)[] = [];
  private readonly store: Store;
  private readonly codeHash: string;
  private on: boolean;

  /** The stored value is the code's hash, so a new code locks everyone out again. */
  constructor(alwaysOn: boolean, store: Store, codeHash = CODE_SHA256) {
    this.store = store;
    this.codeHash = codeHash;
    this.on = alwaysOn || store.getItem(STORE_KEY) === codeHash;
  }

  get unlocked(): boolean {
    return this.on;
  }

  /** Runs `setup` once: now if unlocked, else as soon as the code is entered. */
  whenUnlocked(setup: () => void): void {
    if (this.on) setup();
    else this.waiting.push(setup);
  }

  /** Unlocks if the code is right; remembered across reloads. */
  async enter(text: string): Promise<boolean> {
    if ((await hashCode(text)) !== this.codeHash) return false;
    if (!this.on) {
      this.on = true;
      this.store.setItem(STORE_KEY, this.codeHash);
      for (const setup of this.waiting.splice(0)) setup();
    }
    return true;
  }

  /** Forgets the code. Setups can't be undone, so the cheats are gone after a page reload. */
  forget(): void {
    this.store.removeItem(STORE_KEY);
  }
}
