/**
 * Festival time strings like "Sat 19:00". Festival seconds count from Friday 15 Aug 1969
 * 00:00 EDT. Days Fri–Mon (the Saturday bill ran into Sunday morning; the last set was Monday).
 */
export const FESTIVAL_DAYS = ['Fri', 'Sat', 'Sun', 'Mon'] as const;
export type FestivalDay = (typeof FESTIVAL_DAYS)[number];

export const TIME_PATTERN = /^(Fri|Sat|Sun|Mon) ([01]\d|2[0-3]):([0-5]\d)$/;
export const DAY_SECONDS = 86400;

export function parseFestivalTime(s: string): number {
  const m = TIME_PATTERN.exec(s);
  if (!m) throw new Error(`Invalid festival time "${s}" (expected e.g. "Sat 19:00")`);
  const day = FESTIVAL_DAYS.indexOf(m[1] as FestivalDay);
  return day * DAY_SECONDS + Number(m[2]) * 3600 + Number(m[3]) * 60;
}

export function formatFestivalTime(seconds: number): string {
  const s = Math.floor(seconds);
  const day = Math.floor(s / DAY_SECONDS);
  const rem = s - day * DAY_SECONDS;
  const h = Math.floor(rem / 3600);
  const m = Math.floor((rem % 3600) / 60);
  const name = FESTIVAL_DAYS[day] ?? `Day${day}`;
  return `${name} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
