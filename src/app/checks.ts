/**
 * Manual checks for the dev checklist in the F3 HUD, read from docs/AUDIO-TESTS.md so the
 * doc stays the one source. Pure: no DOM.
 */

export interface Check {
  /** "#8" or "V3": the row's first cell. */
  id: string;
  title: string;
  /** Milestone that makes the check possible ("M6"), or null ("—"). */
  milestone: string | null;
  pass: string;
  go: GoSpec | null;
}

/** "Sat 20:25 @ stage_front", "Sun 02:05", "@ 12,-4". */
export interface GoSpec {
  time: string | null;
  place: { id: string } | { x: number; z: number } | null;
}

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

/** Every row of every table whose header has "#", "From" and "Pass when". */
export function parseChecks(markdown: string): Check[] {
  const out: Check[] = [];
  let cols: string[] | null = null;
  for (const line of markdown.split('\n')) {
    if (!line.trim().startsWith('|')) {
      cols = null;
      continue;
    }
    const c = cells(line);
    if (!cols) {
      const lower = c.map((x) => x.toLowerCase());
      if (lower[0] === '#' && lower.includes('from') && lower.includes('pass when')) cols = lower;
      continue;
    }
    if (c.every((x) => /^:?-+:?$/.test(x))) continue;
    const get = (name: string) => c[cols!.indexOf(name)] ?? '';
    const from = get('from');
    const milestone = /^M\d+$/.test(from) ? from : null;
    out.push({ id: c[0]!.startsWith('#') || /^[A-Z]/.test(c[0]!) ? c[0]! : `#${c[0]}`, title: c[1] ?? '', milestone, pass: get('pass when'), go: parseGo(get('go')) });
  }
  return out;
}

export function parseGo(text: string): GoSpec | null {
  const s = text.trim();
  if (s === '' || s === '—' || s === '-') return null;
  const [timePart, placePart] = s.includes('@') ? s.split('@').map((x) => x.trim()) : [s, ''];
  const time = timePart ? timePart : null;
  let place: GoSpec['place'] = null;
  if (placePart) {
    const m = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(placePart);
    place = m ? { x: Number(m[1]), z: Number(m[2]) } : { id: placePart };
  }
  return time || place ? { time, place } : null;
}

export interface GoWorld {
  /** World position of a prop by id. */
  prop(id: string): { x: number; z: number } | undefined;
  /** World centre of an area by id. */
  area(id: string): { x: number; z: number } | undefined;
  /** Stage centre (what the player faces at an area or a coordinate). */
  stage: { x: number; z: number } | null;
}

/** Facing yaw for looking from a towards b (forward = (−sin yaw, −cos yaw)). */
const yawTowards = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(-(b.x - a.x), -(b.z - a.z));

/**
 * Where the player stands for a Go place: 4 m south of a prop facing it, at an area's centre
 * or a coordinate facing the stage. Null when the id is unknown.
 */
export function resolveGoPlace(place: NonNullable<GoSpec['place']>, world: GoWorld): { x: number; z: number; yaw: number } | null {
  if ('id' in place) {
    const prop = world.prop(place.id);
    if (prop) return { x: prop.x, z: prop.z + 4, yaw: 0 };
    const area = world.area(place.id);
    if (!area) return null;
    return { ...area, yaw: world.stage ? yawTowards(area, world.stage) : 0 };
  }
  return { ...place, yaw: world.stage ? yawTowards(place, world.stage) : 0 };
}

/** Milestones that have checks, in order (M4, M5, …). */
export function milestones(checks: readonly Check[]): string[] {
  return [...new Set(checks.map((c) => c.milestone).filter((m): m is string => m !== null))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

/** The doc's "Current milestone: M6" line (the checklist opens there), or null. */
export function currentMilestone(markdown: string): string | null {
  return /^Current milestone:\s*(M\d+)\s*$/m.exec(markdown)?.[1] ?? null;
}
