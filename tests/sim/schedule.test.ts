import { describe, expect, it } from 'vitest';
import { activeEntry, parseSchedule } from '../../src/sim/schedule.ts';
import { parseFestivalTime } from '../../src/content/time.ts';

describe('schedule lookup', () => {
  const s = parseSchedule([
    { from: 'Sat 10:00', to: 'Sat 18:00', activity: 'wander' },
    { from: 'Sat 18:00', to: 'Sun 02:00', activity: 'sit' },
  ]);
  it('picks the entry whose [from, to) contains t', () => {
    expect(activeEntry(s, parseFestivalTime('Sat 09:59'))).toBeUndefined();
    expect(activeEntry(s, parseFestivalTime('Sat 10:00'))?.activity).toBe('wander');
    expect(activeEntry(s, parseFestivalTime('Sat 18:00'))?.activity).toBe('sit');
    expect(activeEntry(s, parseFestivalTime('Sun 01:59'))?.activity).toBe('sit');
    expect(activeEntry(s, parseFestivalTime('Sun 02:00'))).toBeUndefined();
  });
});
