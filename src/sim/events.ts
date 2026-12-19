import type { Ack } from './commands.ts';

export type SimEvent =
  | { type: 'ack'; ack: Ack }
  | { type: 'paused'; paused: boolean };
