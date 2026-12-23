import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const wav = (path: string) => {
  const b = readFileSync(path);
  const ch = b.readUInt16LE(22);
  const n = (b.length - 44) / 2 / ch;
  const chans = Array.from({ length: ch }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) chans[c]![i] = b.readInt16LE(44 + (i * ch + c) * 2) / 32768;
  return chans;
};

const STAGE = 'public/mods/base/audio/stage';
// Listed from the generator's output, not hard-coded: `npm test` runs gen-audio first.
const mixes = readdirSync(STAGE).filter((f) => f.startsWith('stage_') && f.endsWith('.wav'));

describe('placeholder stage mix (review A1)', () => {
  it('has mixes to check', () => expect(mixes.length).toBeGreaterThan(0));

  it.each(mixes)('%s is stereo with decorrelated channels, so two towers fed L and R do not comb-filter', (file) => {
    const [l, r] = wav(`${STAGE}/${file}`);
    expect(r).toBeDefined();
    let dot = 0, el = 0, er = 0;
    for (let i = 0; i < l!.length; i++) { dot += l![i]! * r![i]!; el += l![i]! ** 2; er += r![i]! ** 2; }
    expect(Math.abs(dot / Math.sqrt(el * er))).toBeLessThan(0.2);
  });
});
