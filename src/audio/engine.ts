import type { AudioConfigSchema } from '../content/schemas/config.ts';
import type { z } from 'zod';
import { AudioAssets, type FetchBinary } from './assets.ts';
import { dbToGain, epochFor, propagationDelay } from './distance.ts';
import { Listener, type V3 } from './listener.ts';
import { Smoothed } from './params.ts';
import { makeImpulseResponse } from './reverbIr.ts';
import { PositionalSource, type SourceDef } from './source.ts';
import { selectVoices } from './voices.ts';
import { attentionOffsets, attentionTarget, smoothAttention, stepDucks, type AttentionCandidate } from './attention.ts';
import { combineDucks, conversationOffsets, stepConversation } from './focus.ts';
import type { AudioEntry } from '../content/schemas/audio.ts';

type AudioConfig = z.infer<typeof AudioConfigSchema>;

export const BUSES = ['stage', 'music', 'voices', 'ambience', 'sfx', 'reverb'] as const;
export type BusName = (typeof BUSES)[number];

/** Category → bus (ambienceSpot shares the ambience bus). */
export const busFor = (category: string): BusName =>
  category === 'ambienceSpot' ? 'ambience' : (BUSES as readonly string[]).includes(category) ? (category as BusName) : 'sfx';

interface Bus {
  /** Per-bus volume (settings, M10). */
  volume: GainNode;
  /** Conversation focus / duck (M8). */
  focus: GainNode;
}

interface Graph {
  ctx: AudioContext;
  buses: Record<BusName, Bus>;
  master: GainNode;
  masterGain: Smoothed;
  pauseDuck: Smoothed;
  listener: Listener;
  assets: AudioAssets;
}

export interface AudioDebugRow {
  id: string;
  category: string;
  distance: number;
  gainDb: number;
  cutoff: number;
  active: boolean;
  loaded: boolean;
}

/**
 * Plan §3.2: category buses → master → soft limiter → destination, one procedural reverb
 * bus, positional sources with our own distance curves and HRTF direction. The context is
 * created on the first user gesture (start()).
 */
export class AudioEngine {
  private graph: Graph | null = null;
  private readonly sources: PositionalSource[] = [];
  private config: AudioConfig | null = null;
  private fetchBinary: FetchBinary = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.arrayBuffer();
  };
  private resolveEntry: (audioId: string) => { entry: AudioEntry; base: string } | undefined = () => undefined;
  private volume = 1;
  private muted = false;
  private paused = false;
  panningModel: PanningModelType = 'HRTF';
  /** Smoothed attention amount (0..1) and the source holding it. */
  attention = 0;
  attentionFocus: string | null = null;
  /** Multiplies the attention duck; a later focus/defocus item can change it. */
  attentionStrength = 1;
  private lastUpdate = -1;
  private readonly ducks = new Map<string, number>();
  /** Conversation focus (plan §3.6): the partner while a dialogue is open, and the smoothed amount. */
  private partner: string | null = null;
  /** Last partner, so their sound stays exempt while the focus fades out. */
  private lastPartner: string | null = null;
  conversation = 0;
  private ambienceFocus: Smoothed | null = null;
  readonly errors: string[] = [];

  get ctx(): AudioContext | null {
    return this.graph?.ctx ?? null;
  }

  configure(config: AudioConfig, resolveEntry: (audioId: string) => { entry: AudioEntry; base: string } | undefined): void {
    this.config = config;
    this.attentionStrength = config.attention.strength;
    this.resolveEntry = resolveEntry;
  }

  addSource(def: SourceDef): void {
    const s = new PositionalSource(def);
    this.sources.push(s);
    if (this.graph) this.loadSource(s, this.graph);
  }

  /** Must be called from a user gesture: creates (first time) and resumes the context. */
  async start(): Promise<void> {
    if (!this.graph) {
      this.graph = this.build(new AudioContext({ latencyHint: 'interactive' }));
      // Safari may suspend the context when the tab is backgrounded.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void this.graph?.ctx.resume();
      });
      for (const s of this.sources) this.loadSource(s, this.graph);
    }
    if (this.graph.ctx.state !== 'running') await this.graph.ctx.resume();
  }

  get volumeLevel(): number {
    return this.volume;
  }

  /** Master volume, 0..1 (perceptual: squared). */
  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    this.applyMaster();
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** Mute key: silences the master without touching the volume setting. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMaster();
  }

  /** Paused game: master ducked by config pause_duck_db (plan §0.10). */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (this.graph && this.config) this.graph.pauseDuck.set(this.graph.ctx, paused ? dbToGain(this.config.pause_duck_db) : 1, 0.15);
  }

  /** A dialogue opened with `npc`, or closed (null). */
  setConversation(npc: string | null): void {
    this.partner = npc;
    if (npc) this.lastPartner = npc;
  }

  /** Max Doppler pitch bend (delay change per second), or null for physical Doppler. */
  dopplerLimit: number | null = null;

  /** Per frame: listener from the camera, voice selection, smoothed source parameters. */
  update(pos: V3, fwd: V3, up: V3): void {
    const g = this.graph;
    if (!g || !this.config || g.ctx.state !== 'running') return;
    g.listener.set(g.ctx, pos, fwd, up);
    const now = g.ctx.currentTime;
    const dt = this.lastUpdate < 0 ? 0 : now - this.lastUpdate;
    this.lastUpdate = now;
    const holders: AttentionCandidate[] = [];
    for (const s of this.sources) {
      if (s.measure(pos) && s.buffer && s.position) holders.push({ id: s.def.id, category: s.def.category, pos: s.position });
    }
    // Attention focus (plan §0.14): each source's duck eases towards its own target.
    const att = this.config.attention;
    const target = attentionTarget(pos, fwd, holders, att);
    this.attentionFocus = target.focusId;
    this.attention = smoothAttention(this.attention, target.amount, dt, att.tau);
    stepDucks(this.ducks, this.sources.map((s) => s.def.id), target.focusId, target.amount, dt, att.tau);
    const conv = this.config.conversation;
    this.conversation = stepConversation(this.conversation, this.partner !== null, dt, conv);
    this.ambienceFocus ??= new Smoothed(g.buses.ambience.focus.gain);
    this.ambienceFocus.set(g.ctx, dbToGain(conv.ambience_db * this.conversation), 0.05);
    const candidates = [];
    for (const s of this.sources) {
      if (!s.position || !s.buffer) continue;
      const o = combineDucks(
        attentionOffsets(s.def.category, false, (this.ducks.get(s.def.id) ?? 0) * this.attentionStrength, att),
        conversationOffsets(s.def.category, s.def.owner !== undefined && s.def.owner === this.lastPartner, this.conversation, conv),
      );
      s.applyAttention(o.db, o.cutoff);
      candidates.push({ id: s.def.id, distance: s.distance, maxDistance: s.def.curve.max_distance, gainDb: s.gainDb, active: s.active });
    }
    const keep = selectVoices(candidates, this.config.max_voices);
    for (const s of this.sources) {
      if (keep.has(s.def.id)) {
        if (!s.active) s.activate(g.ctx, g.buses[busFor(s.def.category)].volume, g.buses.reverb.volume, this.panningModel);
        s.update(g.ctx, dt, this.dopplerLimit);
      } else if (s.active) s.virtualize(g.ctx);
    }
  }

  /**
   * Seconds of a source's loop as the listener hears it right now (output latency and
   * propagation delay included), counted from its epoch; null before the context starts.
   * Figures use it to move in time with their music (plan M5).
   */
  heardTime(sourceId: string | readonly string[]): number | null {
    const g = this.graph;
    // Several ids (copies of one sync group, like the PA towers): the ear locks onto the
    // first arrival, so time from the nearest one that is sounding.
    const ids = typeof sourceId === 'string' ? [sourceId] : sourceId;
    let s: (typeof this.sources)[number] | undefined;
    for (const id of ids) {
      const c = this.sources.find((x) => x.def.id === id);
      if (c && (!s || (Number.isFinite(c.distance) && !(c.distance >= s.distance)))) s = c;
    }
    if (!g || !s) return null;
    const latency = g.ctx.outputLatency || g.ctx.baseLatency || 0;
    const delay = Number.isFinite(s.distance) ? propagationDelay(s.distance, s.def.curve) : 0;
    return g.ctx.currentTime - latency - delay - epochFor(s.def.sync ?? s.def.id);
  }

  debugRows(): AudioDebugRow[] {
    return this.sources.map((s) => ({
      id: s.def.id, category: s.def.category, distance: s.distance, gainDb: s.gainDb, cutoff: s.cutoff, active: s.active, loaded: s.buffer !== null,
    }));
  }

  get activeVoices(): number {
    return this.sources.filter((s) => s.active).length;
  }

  private masterLevel(): number {
    return this.muted ? 0 : dbToGain(this.config!.master_db) * this.volume * this.volume;
  }

  private applyMaster(): void {
    if (!this.graph || !this.config) return;
    this.graph.masterGain.set(this.graph.ctx, this.masterLevel(), 0.05);
  }

  private loadSource(s: PositionalSource, g: Graph): void {
    const r = this.resolveEntry(s.def.audioId);
    if (!r) {
      this.errors.push(`No audio entry "${s.def.audioId}" for source ${s.def.id}`);
      return;
    }
    g.assets.load(r.entry, r.base).then(
      (buf) => {
        if (buf.numberOfChannels !== 1 && s.def.channel === undefined) console.warn(`Positional source ${s.def.id}: audio "${s.def.audioId}" has ${buf.numberOfChannels} channels; positional sources must be mono`);
        s.buffer = buf;
      },
      (e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e);
        this.errors.push(msg);
        console.error(msg);
      },
    );
  }

  private build(ctx: AudioContext): Graph {
    const cfg = this.config;
    if (!cfg) throw new Error('AudioEngine.configure() must run before start()');
    const limiter = new DynamicsCompressorNode(ctx, { threshold: cfg.limiter.threshold_db, ratio: cfg.limiter.ratio, knee: 6, attack: 0.003, release: 0.25 });
    const duck = new GainNode(ctx, { gain: this.paused ? dbToGain(cfg.pause_duck_db) : 1 });
    const master = new GainNode(ctx, { gain: this.masterLevel() });
    master.connect(duck).connect(limiter).connect(ctx.destination);
    const buses = {} as Record<BusName, Bus>;
    for (const name of BUSES) {
      const volume = new GainNode(ctx, { gain: 1 });
      const focus = new GainNode(ctx, { gain: 1 });
      volume.connect(focus);
      buses[name] = { volume, focus };
    }
    // Reverb: the bus volume feeds the convolver; its output goes to master.
    const convolver = new ConvolverNode(ctx);
    const [l, r] = makeImpulseResponse(ctx.sampleRate, cfg.reverb.decay, cfg.reverb.early_ms, cfg.reverb.seed);
    const ir = new AudioBuffer({ numberOfChannels: 2, length: l.length, sampleRate: ctx.sampleRate });
    ir.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
    ir.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
    convolver.buffer = ir;
    for (const name of BUSES) {
      if (name === 'reverb') buses.reverb.focus.connect(convolver).connect(master);
      else buses[name].focus.connect(master);
    }
    return {
      ctx, buses, master,
      masterGain: new Smoothed(master.gain),
      pauseDuck: new Smoothed(duck.gain),
      listener: new Listener(ctx),
      assets: new AudioAssets(ctx, this.fetchBinary, (mime) => document.createElement('audio').canPlayType(mime) !== ''),
    };
  }
}
