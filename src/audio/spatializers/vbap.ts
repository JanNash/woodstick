import type { V3 } from '../listener.ts';

/**
 * Amplitude panning between loudspeakers for the surround mode (plan §3.5). Pure maths:
 * the browser has no panner for more than two channels.
 */
export interface Speaker {
  /** Channel index in the output. */
  channel: number;
  label: string;
  /** Degrees from straight ahead, positive to the right; null for the subwoofer. */
  azimuth: number | null;
}

export type SurroundChannels = 6 | 8;

/**
 * The Web Audio spec (§4.2) fixes the 5.1 order. It defines none for 7.1; this is the
 * WAVE order (back pair, then side pair). Unverified until the friend's test (plan M10).
 */
export const LAYOUTS: Readonly<Record<SurroundChannels, readonly Speaker[]>> = {
  6: [
    { channel: 0, label: 'Front left', azimuth: -30 },
    { channel: 1, label: 'Front right', azimuth: 30 },
    { channel: 2, label: 'Centre', azimuth: 0 },
    { channel: 3, label: 'Subwoofer', azimuth: null },
    { channel: 4, label: 'Surround left', azimuth: -110 },
    { channel: 5, label: 'Surround right', azimuth: 110 },
  ],
  8: [
    { channel: 0, label: 'Front left', azimuth: -30 },
    { channel: 1, label: 'Front right', azimuth: 30 },
    { channel: 2, label: 'Centre', azimuth: 0 },
    { channel: 3, label: 'Subwoofer', azimuth: null },
    { channel: 4, label: 'Back left', azimuth: -150 },
    { channel: 5, label: 'Back right', azimuth: 150 },
    { channel: 6, label: 'Side left', azimuth: -90 },
    { channel: 7, label: 'Side right', azimuth: 90 },
  ],
};
export const LFE_CHANNEL = 3;

/** The layout to use on a device with this many channels; null = no surround. */
export const surroundChannels = (maxChannelCount: number): SurroundChannels | null => (maxChannelCount >= 8 ? 8 : maxChannelCount >= 6 ? 6 : null);

export interface ListenerPose {
  pos: V3;
  fwd: V3;
}

/** Direction to `pos` in degrees, positive to the right of where the listener looks; height is ignored. */
export function azimuthOf(pose: ListenerPose, pos: V3): number {
  const dx = pos.x - pose.pos.x, dz = pos.z - pose.pos.z;
  // Right of forward (fx, fz) on the ground plane is (−fz, fx).
  const { x: fx, z: fz } = pose.fwd;
  return (Math.atan2(-fz * dx + fx * dz, fx * dx + fz * dz) * 180) / Math.PI;
}

/** Closer than this (m, on the ground) a sound spreads over all speakers instead of jumping around. */
const SPREAD_WITHIN_M = 1;
export const spreadAt = (distance: number): number => Math.max(0, 1 - distance / SPREAD_WITHIN_M);

/**
 * Gain per output channel for a sound at `azimuth`: equal-power between the two speakers
 * around it (the squares sum to 1). `spread` 0..1 moves the power evenly onto all of them.
 */
export function vbapGains(layout: readonly Speaker[], azimuth: number, spread = 0): number[] {
  const ring = layout.filter((s) => s.azimuth !== null).map((s) => ({ channel: s.channel, az: s.azimuth! })).sort((a, b) => a.az - b.az);
  const power = new Array<number>(layout.length).fill(0);
  const az = ((((azimuth + 180) % 360) + 360) % 360) - 180;
  // The pair around it; behind the last speaker the ring wraps to the first.
  let i = ring.findIndex((s) => s.az > az);
  if (i < 0) i = 0;
  const right = ring[i]!, left = ring[(i + ring.length - 1) % ring.length]!;
  const wrap = (d: number) => (d < 0 ? d + 360 : d);
  const t = wrap(az - left.az) / wrap(right.az - left.az);
  power[left.channel] = Math.cos((t * Math.PI) / 2) ** 2;
  power[right.channel] = Math.sin((t * Math.PI) / 2) ** 2;
  for (const s of ring) power[s.channel] = power[s.channel]! * (1 - spread) + spread / ring.length;
  return power.map(Math.sqrt);
}
