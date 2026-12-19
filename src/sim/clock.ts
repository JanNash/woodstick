/**
 * Festival clock (plan M3, §9). Festival time accumulates scale × dt, and the scale can
 * change at any time, optionally ramped linearly over rampDuration seconds of sim time.
 * State is a single ClockAnchor; festival time is its closed-form integral, so a client
 * (or the future server broadcast) derives exactly the same time from the latest anchor,
 * also during a ramp.
 */
export interface ClockAnchor {
  /** Festival seconds (since Fri 15 Aug 1969 00:00 EDT) at simTime. */
  festivalTime: number;
  /** Sim seconds at which this anchor was taken. */
  simTime: number;
  /** Scale at simTime. */
  scale0: number;
  /** Scale after the ramp. */
  scale1: number;
  /** Ramp length in sim seconds, starting at simTime (0 = instant). */
  rampDuration: number;
}

export function createAnchor(festivalTime: number, simTime: number, scale: number): ClockAnchor {
  return { festivalTime, simTime, scale0: scale, scale1: scale, rampDuration: 0 };
}

/** Scale at sim time t (t ≥ anchor.simTime). */
export function scaleAt(a: ClockAnchor, t: number): number {
  if (a.rampDuration <= 0) return a.scale1;
  const u = Math.min(Math.max((t - a.simTime) / a.rampDuration, 0), 1);
  return a.scale0 + (a.scale1 - a.scale0) * u;
}

/** Festival time at sim time t: the exact integral of scaleAt from anchor.simTime to t. */
export function festivalTimeAt(a: ClockAnchor, t: number): number {
  const tau = Math.max(0, t - a.simTime);
  if (a.rampDuration <= 0) return a.festivalTime + a.scale1 * tau;
  const r = Math.min(tau, a.rampDuration);
  const ramp = a.scale0 * r + ((a.scale1 - a.scale0) * r * r) / (2 * a.rampDuration);
  return a.festivalTime + ramp + a.scale1 * Math.max(0, tau - a.rampDuration);
}

/** New anchor that starts ramping from the current scale to `target` at sim time t (no time jump). */
export function rampTo(a: ClockAnchor, t: number, target: number, rampSeconds: number): ClockAnchor {
  return {
    festivalTime: festivalTimeAt(a, t),
    simTime: t,
    scale0: scaleAt(a, t),
    scale1: target,
    rampDuration: Math.max(0, rampSeconds),
  };
}

/** New anchor with festival time moved by `seconds` (debug "T"); keeps the current ramp state. */
export function jumpBy(a: ClockAnchor, t: number, seconds: number): ClockAnchor {
  const remaining = a.rampDuration > 0 ? Math.max(0, a.simTime + a.rampDuration - t) : 0;
  return { festivalTime: festivalTimeAt(a, t) + seconds, simTime: t, scale0: scaleAt(a, t), scale1: a.scale1, rampDuration: remaining };
}
