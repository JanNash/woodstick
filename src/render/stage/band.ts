/**
 * Band members on the stage deck (plan M6): positions, looks and poses from the act's
 * instrument list in lineup.yaml. Pure (no three), so it's unit-tested.
 */
import type { FigureLook, FigureProp } from '../figures/figureRenderer.ts';
import { hash01 } from '../../core/math.ts';

export type Instrument = 'guitar' | 'bass' | 'drums' | 'keys' | 'organ' | 'vocals' | 'horns' | 'percussion';

export interface Deck {
  /** Centre of the deck, world metres; y = deck surface height. */
  x: number;
  y: number;
  z: number;
  /** Width (across the front) and depth. */
  w: number;
  d: number;
  /** Stage rotation, radians (0 = the front faces +Z, towards the crowd). */
  rot: number;
}

export interface BandSlot {
  instrument: Instrument;
  x: number;
  y: number;
  z: number;
  /** Facing the crowd. */
  yaw: number;
  pose: string;
  look: FigureLook;
}

const BACK: ReadonlySet<Instrument> = new Set(['drums', 'keys', 'organ']);

const POSE: Record<Instrument, string> = {
  guitar: 'play_guitar', bass: 'play_guitar', drums: 'play_drums', keys: 'play_keys', organ: 'play_keys', vocals: 'sing', horns: 'play_horn', percussion: 'play_perc',
};
const PROP: Record<Instrument, FigureProp> = {
  guitar: 'guitar', bass: 'bass', drums: 'drums', keys: 'keys', organ: 'keys', vocals: 'mic', horns: 'horn', percussion: 'conga',
};

const TINTS = ['#c9a36b', '#8f3b2e', '#d9c7a1', '#4a5f86', '#6f7f4a', '#b8743a', '#7b5a7e', '#e0b84a', '#3f6e6a', '#a8563a'];
const HAIR = ['long', 'long', 'short', 'afro', 'long', 'none'] as const;

/** Front-line spacing and back-line spacing, metres. */
const FRONT_GAP = 2.1;
const BACK_GAP = 2.8;

/**
 * Lay out a band: drums, keys and organ on a back line, everyone else on a front line with
 * singers in the middle; both lines centred across the deck, all facing the crowd.
 */
export function layoutBand(actId: string, instruments: readonly Instrument[], deck: Deck): BandSlot[] {
  const indexed = instruments.map((instrument, i) => ({ instrument, i }));
  const back = indexed.filter((m) => BACK.has(m.instrument));
  const others = indexed.filter((m) => !BACK.has(m.instrument) && m.instrument !== 'vocals');
  const singers = indexed.filter((m) => m.instrument === 'vocals');
  // Singers in the centre of the front line, the rest split either side.
  const half = Math.ceil(others.length / 2);
  const front = [...others.slice(0, half), ...singers, ...others.slice(half)];
  const lineZ = { front: deck.d * 0.3, back: -deck.d * 0.06 };
  const cos = Math.cos(deck.rot), sin = Math.sin(deck.rot);
  const place = (members: typeof indexed, z: number, gap: number) =>
    members.map((m, k) => {
      const lx = (k - (members.length - 1) / 2) * Math.min(gap, (deck.w * 0.85) / Math.max(1, members.length - 1 || 1));
      // Rotate the local layout (x across, +z towards the crowd) by the stage rotation.
      return { m, x: deck.x + lx * cos + z * sin, z: deck.z - lx * sin + z * cos };
    });
  const placed = [...place(front, lineZ.front, FRONT_GAP), ...place(back, lineZ.back, BACK_GAP)];
  // Facing +Z (local) = yaw π at rot 0 (forward is (−sin yaw, −cos yaw)).
  const yaw = Math.PI + deck.rot;
  return placed
    .sort((a, b) => a.m.i - b.m.i)
    .map(({ m, x, z }) => ({ instrument: m.instrument, x, y: deck.y, z, yaw, pose: POSE[m.instrument], look: bandLook(actId, m.i, m.instrument) }));
}

/** A band member's look: deterministic per act and position in the line-up. */
export function bandLook(actId: string, index: number, instrument: Instrument): FigureLook {
  const r = (k: number) => hash01(`${actId}/${index}/${k}`);
  return {
    height: 1.62 + 0.28 * r(1),
    build: 0.15 + 0.6 * r(2),
    hair: HAIR[Math.floor(r(3) * HAIR.length)]!,
    tint: TINTS[Math.floor(r(4) * TINTS.length)]!,
    prop: PROP[instrument],
  };
}
