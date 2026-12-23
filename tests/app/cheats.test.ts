import { describe, expect, it } from 'vitest';
import { Cheats, hashCode } from '../../src/app/cheats.ts';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('cheat code', () => {
  it('unlocks with the right code in any case, spacing and punctuation, and runs waiting setups once', async () => {
    const c = new Cheats(false, store(), await hashCode('opensesame'));
    let ran = 0;
    c.whenUnlocked(() => ran++);
    expect(await c.enter('open barley')).toBe(false);
    expect([c.unlocked, ran]).toEqual([false, 0]);
    expect(await c.enter(' Open, Sesame! ')).toBe(true);
    expect(await c.enter('opensesame')).toBe(true);
    expect([c.unlocked, ran]).toEqual([true, 1]);
    c.whenUnlocked(() => ran++);
    expect(ran).toBe(2);
  });

  it('stays unlocked after a reload until the code changes', async () => {
    const s = store();
    const hash = await hashCode('opensesame');
    await new Cheats(false, s, hash).enter('opensesame');
    expect(new Cheats(false, s, hash).unlocked).toBe(true);
    expect(new Cheats(false, s, await hashCode('newcode')).unlocked).toBe(false);
  });

  it('is locked again after forgetting the code and reloading', async () => {
    const s = store();
    const hash = await hashCode('opensesame');
    const c = new Cheats(false, s, hash);
    await c.enter('opensesame');
    c.forget();
    expect(new Cheats(false, s, hash).unlocked).toBe(false);
  });

  it('is always unlocked in dev builds, and an empty code never works', async () => {
    expect(new Cheats(true, store()).unlocked).toBe(true);
    expect(await new Cheats(false, store()).enter('  ')).toBe(false);
  });
});
