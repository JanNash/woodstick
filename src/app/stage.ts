import type { ContentRegistry, LineupMeta } from '../content/registry.ts';
import type { Act } from '../content/schemas/lineup.ts';
import { StageMix } from '../audio/stageMix.ts';
import type { StageState } from '../sim/systems/lineup.ts';

/**
 * Presentation side of the stage (plan M6): reads the sim's stage state and drives the
 * stage audio crossfade. Never writes sim state.
 */
export class StageView {
  readonly mix = new StageMix(3);
  readonly acts: ReadonlyMap<string, Act>;
  readonly changeoverAudio: string | null;

  constructor(registry: ContentRegistry) {
    this.acts = new Map(registry.list<Act>('act').map(([, e]) => [e.value.id, e.value]));
    this.changeoverAudio = registry.get<LineupMeta>('lineup/main')?.value.changeover_audio ?? null;
  }

  /** The loop the stage should play now. */
  audioFor(stage: Readonly<StageState>): string | null {
    if (stage.phase === 'act' && stage.act !== null) return this.acts.get(stage.act)?.audio ?? null;
    if (stage.phase === 'changeover') return this.changeoverAudio;
    return null;
  }

  /** Per frame, dt in real seconds. */
  update(dt: number, stage: Readonly<StageState>): void {
    this.mix.update(dt, this.audioFor(stage), stage.phase);
  }
}
