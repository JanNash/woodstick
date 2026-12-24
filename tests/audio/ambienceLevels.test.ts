import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { distanceGain, gainToDb, type CategoryCurve } from '../../src/audio/distance.ts';
import { biquad, rmsDb } from '../../tools/audio/dsp.ts';

const BASE = 'public/mods/base';
/** Level around a cricket's pitch, dB (left channel). */
const chirpDb = (id: string) => {
  const b = readFileSync(`${BASE}/audio/ambience/${id}.wav`);
  const step = 2 * b.readUInt16LE(22);
  const x = Float32Array.from({ length: (b.length - 44) / step }, (_, i) => b.readInt16LE(44 + i * step) / 32768);
  return rmsDb(biquad(biquad(x, 'bandpass', 4500, 2.2), 'bandpass', 4500, 2.2));
};

// Owner check V33: the bed's crickets drowned out the ones in the grass.
it('crickets in the grass stand out from the night beds out to 14 m', () => {
  const config = parse(readFileSync(`${BASE}/config.yaml`, 'utf8')) as { audio: { beds: { gain_db: number }; categories: { ambienceSpot: CategoryCurve } } };
  const map = parse(readFileSync(`${BASE}/map.yaml`, 'utf8')) as { regions: { sounds: { audio?: string; gain_db?: number }[] }[] };
  const spots = map.regions.flatMap((r) => r.sounds).filter((s) => s.audio === 'crickets_spot');
  expect(spots.length).toBeGreaterThan(0);
  const bed = Math.max(chirpDb('amb_dusk'), chirpDb('amb_night')) + config.audio.beds.gain_db;
  for (const s of spots) {
    const spot = chirpDb('crickets_spot') + (s.gain_db ?? 0) + gainToDb(distanceGain(14, config.audio.categories.ambienceSpot));
    expect(spot - bed).toBeGreaterThan(6);
  }
});
