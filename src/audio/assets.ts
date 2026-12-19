import type { AudioEntry } from '../content/schemas/audio.ts';

export type Codec = 'opus' | 'aac' | 'wav';

/** Codec preference (plan §6.2): Opus if playable, else AAC; WAV (placeholders) last. Pure. */
export function codecOrder(files: AudioEntry['files'], canOpus: boolean, canAac: boolean): Codec[] {
  const order: Codec[] = [];
  if (files.opus && canOpus) order.push('opus');
  if (files.aac && canAac) order.push('aac');
  if (files.wav) order.push('wav');
  // Try the rest anyway if decoding the preferred one fails (canPlayType can be wrong).
  for (const c of ['opus', 'aac'] as const) if (files[c] && !order.includes(c)) order.push(c);
  return order;
}

export type FetchBinary = (url: string) => Promise<ArrayBuffer>;

/** Loads and decodes each audio entry once, trying codecs in order. */
export class AudioAssets {
  private readonly cache = new Map<string, Promise<AudioBuffer>>();
  private readonly ctx: BaseAudioContext;
  private readonly fetchBinary: FetchBinary;
  private readonly canOpus: boolean;
  private readonly canAac: boolean;

  constructor(ctx: BaseAudioContext, fetchBinary: FetchBinary, canPlay: (mime: string) => boolean) {
    this.ctx = ctx;
    this.fetchBinary = fetchBinary;
    this.canOpus = canPlay('audio/ogg; codecs="opus"');
    this.canAac = canPlay('audio/mp4; codecs="mp4a.40.2"');
  }

  /** `base` is the pack's URL (ending in "/"). */
  load(entry: AudioEntry, base: string): Promise<AudioBuffer> {
    const key = `${base}${entry.id}`;
    let p = this.cache.get(key);
    if (!p) {
      p = this.decodeFirst(entry, base);
      this.cache.set(key, p);
    }
    return p;
  }

  private async decodeFirst(entry: AudioEntry, base: string): Promise<AudioBuffer> {
    const failures: string[] = [];
    for (const codec of codecOrder(entry.files, this.canOpus, this.canAac)) {
      const url = `${base}audio/${entry.files[codec]!}`;
      try {
        return await this.ctx.decodeAudioData(await this.fetchBinary(url));
      } catch (e) {
        failures.push(`${codec}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    throw new Error(`Couldn't load audio "${entry.id}" (${failures.join('; ')})`);
  }
}
