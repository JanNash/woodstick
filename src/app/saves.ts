import { z } from 'zod';
import type { SimSave } from '../sim/save.ts';

/** Raise this when SimSave changes; older saves are then refused. */
export const SAVE_FORMAT = 2;

/** Each set of packs has its own save, so trying a mod leaves the normal game alone (owner, plan §0.32). */
export const saveKey = (packs: readonly { id: string }[]): string => {
  const ids = packs.map((p) => p.id).join();
  return ids === 'base' ? 'woodstick.save' : `woodstick.save:${ids}`;
};

const num = z.number();
const Vec = z.strictObject({ x: num, y: num, z: num });
const State = z.strictObject({
  tick: z.int().min(0),
  simTime: num.min(0),
  clock: z.strictObject({ festivalTime: num, simTime: num.min(0), scale0: num.min(0), scale1: num.min(0), rampDuration: num.min(0) }),
  player: z.strictObject({ pos: Vec, yaw: num, pitch: num }),
  npcs: z.array(z.strictObject({
    id: z.string(), present: z.boolean(), activity: z.string(), place: z.string().nullable(), pos: Vec, yaw: num, moving: z.boolean(), walked: num,
    goal: z.strictObject({ x: num, z: num, yaw: num }).nullable(), entryFrom: num.nullable(), wait: num, rolls: z.int().min(0),
    detour: num, detourSide: num, detourDir: num, stuck: num, best: num.nullable(),
  })),
  flags: z.array(z.string()),
  quests: z.record(z.string(), z.strictObject({ state: z.enum(['active', 'done', 'failed']), objective: z.int().min(0), objectives: z.array(z.string()) })),
  items: z.array(z.string()),
  pickedUp: z.array(z.string()),
  rng: z.tuple([z.int(), z.int(), z.int(), z.int()]),
});

const Envelope = z.object({ format: z.int(), packs: z.array(z.object({ id: z.string(), version: z.string() })) });

export interface PackVersion {
  id: string;
  version: string;
}

export type LoadedSave = { kind: 'none' } | { kind: 'ok'; state: SimSave } | { kind: 'unfit'; message: string };

const DAMAGED = 'Your saved game is damaged and can\'t be continued.';
export const OTHER_VERSION = 'Your saved game is from another version and can\'t be continued.';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The saved game of this set of packs, in the browser's storage (plan M9b). Settings and cheats have their own keys. */
export class SaveStore {
  private readonly store: Store;
  private readonly packs: PackVersion[];
  private readonly key: string;
  private last = '';
  private failed = false;

  constructor(store: Store, packs: readonly PackVersion[]) {
    this.store = store;
    this.packs = packs.map(({ id, version }) => ({ id, version }));
    this.key = saveKey(packs);
  }

  /** Never throws: anything that can't be used comes back as `unfit`, with a message for the player. */
  load(): LoadedSave {
    let raw: unknown;
    try {
      const text = this.store.getItem(this.key);
      if (text === null) return { kind: 'none' };
      raw = JSON.parse(text);
    } catch {
      return { kind: 'unfit', message: DAMAGED };
    }
    const envelope = Envelope.safeParse(raw);
    if (!envelope.success) return { kind: 'unfit', message: DAMAGED };
    if (envelope.data.format !== SAVE_FORMAT) return { kind: 'unfit', message: OTHER_VERSION };
    if (envelope.data.packs.map((p) => p.id).join() !== this.packs.map((p) => p.id).join()) return { kind: 'unfit', message: DAMAGED }; // the key says otherwise
    if (envelope.data.packs.some((p, i) => p.version !== this.packs[i]!.version)) return { kind: 'unfit', message: OTHER_VERSION };
    const state = State.safeParse((raw as { state?: unknown }).state);
    return state.success ? { kind: 'ok', state: state.data } : { kind: 'unfit', message: DAMAGED };
  }

  /**
   * Save, unless nothing but the tick count changed since the last time: closing an old,
   * paused tab must not overwrite what was played in another one since.
   */
  write(state: SimSave): void {
    const now = JSON.stringify({ ...state, tick: 0 });
    if (now === this.last) return;
    try {
      this.store.setItem(this.key, JSON.stringify({ format: SAVE_FORMAT, packs: this.packs, state }));
      this.last = now;
    } catch (e) {
      if (!this.failed) console.warn('Saving the game failed', e);
      this.failed = true;
    }
  }
}
