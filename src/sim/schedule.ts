import { parseFestivalTime } from '../content/time.ts';

export interface TimedEntry {
  from: string;
  to: string;
}

/** A schedule with its festival times parsed once. */
export interface ParsedSchedule<T extends TimedEntry> {
  entries: { from: number; to: number; entry: T }[];
}

export function parseSchedule<T extends TimedEntry>(schedule: readonly T[]): ParsedSchedule<T> {
  return { entries: schedule.map((entry) => ({ from: parseFestivalTime(entry.from), to: parseFestivalTime(entry.to), entry })) };
}

/** The entry active at festival time t ([from, to)), or undefined between entries. */
export function activeEntry<T extends TimedEntry>(s: ParsedSchedule<T>, t: number): T | undefined {
  return s.entries.find((e) => t >= e.from && t < e.to)?.entry;
}
