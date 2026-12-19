import type { Ack } from './commands.ts';
import type { ClockAnchor } from './clock.ts';

export type SimEvent =
  | { type: 'ack'; ack: Ack }
  | { type: 'paused'; paused: boolean }
  /** Emitted on every clock change; the unit the server will broadcast later (§9). */
  | { type: 'clockAnchor'; anchor: ClockAnchor };
