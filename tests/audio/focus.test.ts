import { describe, expect, it } from 'vitest';
import { combineDucks, conversationOffsets, stepConversation } from '../../src/audio/focus.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

const run = (from: number, open: boolean, seconds: number, cfg: Parameters<typeof stepConversation>[3]) => {
  let a = from;
  for (let t = 0; t < seconds; t += 1 / 60) a = stepConversation(a, open, 1 / 60, cfg);
  return a;
};

describe('conversation focus (§3.6)', () => {
  it('M8 AC: the stage drops about 8 dB and dulls within about 0.5 s, and recovers after closing', async () => {
    const { registry } = await loadContentFromDisk();
    const cfg = registry.config!.audio.conversation;
    const open = run(0, true, 0.5, cfg);
    const stage = conversationOffsets('stage', false, open, cfg);
    expect(stage.db).toBeLessThan(-7.5);
    expect(stage.db).toBeGreaterThanOrEqual(-8);
    expect(stage.cutoff).toBeLessThan(4000);
    const closed = run(open, false, 2, cfg);
    expect(conversationOffsets('stage', false, closed, cfg).db).toBeGreaterThan(-0.1);
  });

  it("other music and voices drop 6 dB, the partner's own sound and unducked categories don't", async () => {
    const { registry } = await loadContentFromDisk();
    const cfg = registry.config!.audio.conversation;
    expect(conversationOffsets('music', false, 1, cfg).db).toBe(-6);
    expect(conversationOffsets('voices', false, 1, cfg).db).toBe(-6);
    expect(conversationOffsets('music', true, 1, cfg)).toEqual({ db: 0, cutoff: 20000 });
    expect(conversationOffsets('ambienceSpot', false, 1, cfg)).toEqual({ db: 0, cutoff: 20000 });
    expect(cfg.ambience_db).toBe(-3);
  });

  it('is faster in than out, and attention and conversation take the stronger duck, not the sum', () => {
    const cfg = { tau_open: 0.15, tau_close: 0.4, duck: {}, ambience_db: -3 };
    expect(run(0, true, 0.2, cfg)).toBeGreaterThan(1 - run(1, false, 0.2, cfg));
    expect(combineDucks({ db: -7, cutoff: 5000 }, { db: -8, cutoff: 3500 })).toEqual({ db: -8, cutoff: 3500 });
    expect(combineDucks({ db: -3, cutoff: 20000 }, { db: 0, cutoff: 20000 })).toEqual({ db: -3, cutoff: 20000 });
  });
});
