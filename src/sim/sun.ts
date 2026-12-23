/**
 * Simple analytic sun and moon model for Bethel, NY in mid-August 1969 (plan M3: no
 * astronomical precision needed). Times are festival seconds since Fri 15 Aug 1969 00:00 EDT.
 */
export const SITE = { latDeg: 41.7, lonDeg: -74.88, utcOffsetHours: -4 } as const;
const DEG = Math.PI / 180;
/** Day of year of Friday 15 Aug 1969. */
const DAY_OF_YEAR_FRI = 227;
/** New moon: 13 Aug 1969 01:16 EDT (docs/history.md §3), as festival seconds (negative). */
const NEW_MOON_FESTIVAL_SECONDS = -(2 * 86400) + (1 * 3600 + 16 * 60);
const SYNODIC_DAYS = 29.530588;

export interface SkyPosition {
  /** Degrees above the horizon (negative below). */
  elevation: number;
  /** Degrees clockwise from north. */
  azimuth: number;
}

function solarParams(festivalSeconds: number) {
  const dayIndex = Math.floor(festivalSeconds / 86400);
  const n = DAY_OF_YEAR_FRI + dayIndex + (festivalSeconds / 86400 - dayIndex);
  const decl = 23.44 * Math.sin(((360 / 365) * (284 + n)) * DEG);
  const b = ((360 / 365) * (n - 81)) * DEG;
  const eotMin = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const clockHours = (festivalSeconds / 3600) % 24;
  const meridian = SITE.utcOffsetHours * 15;
  const solarHours = clockHours + (4 * (SITE.lonDeg - meridian) + eotMin) / 60;
  return { decl, hourAngle: 15 * (solarHours - 12) };
}

function position(declDeg: number, hourAngleDeg: number): SkyPosition {
  const lat = SITE.latDeg * DEG;
  const d = declDeg * DEG;
  const h = hourAngleDeg * DEG;
  const sinEl = Math.sin(lat) * Math.sin(d) + Math.cos(lat) * Math.cos(d) * Math.cos(h);
  const elevation = Math.asin(Math.max(-1, Math.min(1, sinEl))) / DEG;
  const az = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(lat) - Math.tan(d) * Math.cos(lat)) / DEG + 180;
  return { elevation, azimuth: ((az % 360) + 360) % 360 };
}

export function sunPosition(festivalSeconds: number): SkyPosition {
  const { decl, hourAngle } = solarParams(festivalSeconds);
  return position(decl, hourAngle);
}

/** Moon phase: 0 = new, 0.5 = full. */
export function moonPhase(festivalSeconds: number): number {
  const days = (festivalSeconds - NEW_MOON_FESTIVAL_SECONDS) / 86400;
  return (((days / SYNODIC_DAYS) % 1) + 1) % 1;
}

/** Illuminated fraction 0..1. */
export const moonIllumination = (phase: number): number => (1 - Math.cos(phase * 2 * Math.PI)) / 2;

/**
 * Moon: trails the sun by its elongation along the ecliptic (declination from the
 * ecliptic longitude, ignoring the moon's orbital tilt). Good to within an hour or so for
 * rise/set; the real crescent set about 21:30 on Sat 16 Aug (history §3), this model about 21:56.
 */
export function moonPosition(festivalSeconds: number): SkyPosition {
  const { hourAngle } = solarParams(festivalSeconds);
  const elong = moonPhase(festivalSeconds) * 360;
  // Sun's ecliptic longitude in mid-August ≈ 143° + ~0.986°/day.
  const sunLon = 142.5 + 0.9856 * (festivalSeconds / 86400);
  const moonDecl = Math.asin(Math.sin(23.44 * DEG) * Math.sin((sunLon + elong) * DEG)) / DEG;
  return position(moonDecl, hourAngle - elong);
}

export const PHASES = ['dawn', 'day', 'dusk', 'night'] as const;
export type Phase = (typeof PHASES)[number];
export interface PhaseWeights { dawn: number; day: number; dusk: number; night: number }

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Phase blend weights from sun elevation (sum to 1). Day fades in above 0°, night below
 * −4°…−14°; the twilight remainder is dawn before solar noon and dusk after.
 */
export function phaseWeights(festivalSeconds: number): PhaseWeights {
  const { elevation } = sunPosition(festivalSeconds);
  const { hourAngle } = solarParams(festivalSeconds);
  const day = smoothstep(0, 12, elevation);
  const night = 1 - smoothstep(-14, -4, elevation);
  const twilight = Math.max(0, 1 - day - night);
  const h = ((hourAngle % 360) + 540) % 360 - 180; // −180..180, negative = morning
  const morning = h < 0;
  return { dawn: morning ? twilight : 0, dusk: morning ? 0 : twilight, day, night };
}

export function dominantPhase(w: PhaseWeights): Phase {
  let best: Phase = 'day';
  for (const k of ['dawn', 'day', 'dusk', 'night'] as const) if (w[k] > w[best]) best = k;
  return best;
}
