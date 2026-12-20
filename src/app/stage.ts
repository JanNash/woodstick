import * as THREE from 'three';
import type { ContentRegistry, LineupMeta } from '../content/registry.ts';
import type { Act } from '../content/schemas/lineup.ts';
import type { Region } from '../content/schemas/map.ts';
import { StageMix } from '../audio/stageMix.ts';
import type { StageState } from '../sim/systems/lineup.ts';
import type { Terrain } from '../sim/terrain.ts';
import type { FigureRenderer, FigureState } from '../render/figures/figureRenderer.ts';
import { layoutBand, type BandSlot } from '../render/stage/band.ts';
import { StageSign } from '../render/stage/sign.ts';
import { parseFestivalTime } from '../content/time.ts';

interface StageDeps {
  scene: THREE.Scene;
  figures: FigureRenderer;
  terrainFor: (region: Region) => Terrain;
  /** Seconds of a source's loop as heard now (AudioEngine.heardTime). */
  heardTime: (sourceId: string | readonly string[]) => number | null;
}

/**
 * Presentation side of the stage (plan M6): reads the sim's stage state and drives the
 * stage audio crossfade, the band figures and the act sign. Never writes sim state.
 */
export class StageView {
  readonly mix = new StageMix(3);
  readonly acts: ReadonlyMap<string, Act>;
  readonly changeoverAudio: string | null;
  private readonly registry: ContentRegistry;
  /** Band members of every act, in figure order: figure index = firstFigure + k. */
  private band: { act: string; slot: BandSlot }[] = [];
  private firstFigure = 0;
  private sign: StageSign | null = null;
  /** A stage-fed source whose loop phase the band follows (id prefix; + ":" + audio id). */
  /** Every emitter that plays the stage feed (the band keeps time with the nearest). */
  private beatSources: string[] = [];

  constructor(registry: ContentRegistry) {
    this.registry = registry;
    const acts = registry.list<Act>('act').map(([, e]) => e.value);
    acts.sort((a, b) => parseFestivalTime(a.from) - parseFestivalTime(b.from));
    this.acts = new Map(acts.map((a) => [a.id, a]));
    this.changeoverAudio = registry.get<LineupMeta>('lineup/main')?.value.changeover_audio ?? null;
    for (const region of registry.regions) {
      for (const fed of region.sounds) if (fed.feed === 'stage') this.beatSources.push(`${region.id}/${fed.id}`);
    }
  }

  /** Band figures and the sign (needs the scene, so after construction). */
  build(deps: StageDeps): void {
    const meta = this.registry.get<LineupMeta>('lineup/main')?.value;
    if (!meta) return;
    for (const region of this.registry.regions) {
      const terrain = deps.terrainFor(region);
      const stage = region.props.find((p) => p.id === meta.stage);
      if (stage && 'box' in stage.shape) {
        const x = region.origin.x + stage.at.x, z = region.origin.z + stage.at.z;
        const deck = { x, z, y: terrain.heightAt(x, z) + stage.shape.box.h, w: stage.shape.box.w, d: stage.shape.box.d, rot: (stage.rot_deg * Math.PI) / 180 };
        this.firstFigure = deps.figures.count;
        for (const act of this.acts.values()) {
          for (const slot of layoutBand(act.id, act.band.map((b) => b.instrument), deck)) {
            deps.figures.add({ id: `${act.id}/${this.band.length}`, look: slot.look, bpm: act.bpm, beat: () => this.beat(act) });
            this.band.push({ act: act.id, slot });
          }
        }
      }
      const signProp = meta.sign !== undefined ? region.props.find((p) => p.id === meta.sign) : undefined;
      if (signProp && 'box' in signProp.shape) {
        const x = region.origin.x + signProp.at.x, z = region.origin.z + signProp.at.z;
        const b = signProp.shape.box;
        this.sign = new StageSign(b.w, b.h, b.d, new THREE.Vector3(x, terrain.heightAt(x, z), z), (signProp.rot_deg * Math.PI) / 180);
        deps.scene.add(this.sign.mesh);
      }
    }
    this.heard = deps.heardTime;
  }

  private heard: StageDeps['heardTime'] = () => null;

  /** Number of band figures (all acts). */
  get bandFigures(): number {
    return this.band.length;
  }

  /** Band members on stage now. */
  bandOnStage(stage: Readonly<StageState>): number {
    return stage.phase === 'act' && stage.act !== null ? (this.acts.get(stage.act)?.band.length ?? 0) : 0;
  }

  /** Beats of the act on stage now as heard; null between acts. */
  beatNow(stage: Readonly<StageState>): number | null {
    const act = stage.phase === 'act' && stage.act !== null ? this.acts.get(stage.act) : undefined;
    return act ? this.beat(act) : null;
  }

  /** Beats of an act's loop as heard now; null without audio (figures use their own clock). */
  beat(act: Act): number | null {
    if (this.beatSources.length === 0) return null;
    const t = this.heard(this.beatSources.map((s) => `${s}:${act.audio}`));
    return t === null ? null : (t * act.bpm) / 60;
  }

  /** Figure state for band figure k (0-based within the band). */
  figureState(k: number, stage: Readonly<StageState>, out: FigureState): FigureState {
    const m = this.band[k]!;
    out.present = stage.phase === 'act' && stage.act === m.act;
    out.x = m.slot.x;
    out.y = m.slot.y;
    out.z = m.slot.z;
    out.yaw = m.slot.yaw;
    out.activity = m.slot.pose;
    return out;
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
    if (this.sign) {
      const name = (id: string | null) => (id === null ? '' : (this.registry.actName(id) ?? id));
      if (stage.phase === 'act') this.sign.show({ kicker: 'On stage', title: name(stage.act), seed: stage.act! });
      else if (stage.phase === 'changeover') this.sign.show({ kicker: 'Up next', title: name(stage.act), seed: stage.act! });
      else this.sign.show({ kicker: '', title: 'Woodstick', seed: 'closed' });
    }
  }
}
