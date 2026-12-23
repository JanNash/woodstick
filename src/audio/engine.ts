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
import { AmbienceBed, type BedDef } from './bed.ts';
import { createLimiter, createSpread, createSubwooferSend, setDestinationChannels, type Stage } from './output.ts';
import { spatializerFactory, usableMode, type OutputMode, type SpatializerFactory } from './spatializers/index.ts';
import { surroundChannels, type ListenerPose, type SurroundChannels } from './spatializers/vbap.ts';

type AudioConfig = z.infer<typeof AudioConfigSchema>;

export const BUSES = ['stage', 'music', 'voices', 'ambience', 'sfx', 'reverb'] as const;
export type BusName = (typeof BUSES)[number];

/** Category → bus (ambienceSpot shares the ambience bus). */
export const busFor = (category: string): BusName =>
  category === 'ambienceSpot' ? 'ambience' : (BUSES as readonly string[]).includes(category) ? (category as BusName) : 'sfx';

/** Buses with their own volume setting (plan §3.5). */
export const VOLUME_BUSES = ['stage', 'music', 'voices', 'ambience'] as const;
export type VolumeBus = (typeof VOLUME_BUSES)[number];

const SWITCH_TAU_S = 0.008;
const SWITCH_MS = 40;

/** The test tone's stops around the listener: label and degrees to the right of straight ahead. */
export const TEST_TONE_STEPS = [['Front', 0], ['Right', 90], ['Back', 180], ['Left', 270]] as const;
const TEST_TONE_EVERY_S = 0.9;

/** What depends on the number of output channels. */
interface OutputGraph {
  channels: SurroundChannels | null;
  limiter: Stage;
  bedSpread: Stage;
  reverbSpread: Stage;
  subwoofer: Stage | null;
}

interface Bus {
  /** Per-bus volume (settings). */
  volume: GainNode;
  volumeParam: Smoothed;
  /** Conversation focus / duck (M8). */
  focus: GainNode;
}

interface Graph {
  ctx: AudioContext;
  buses: Record<BusName, Bus>;
  master: GainNode;
  masterGain: Smoothed;
  pauseDuck: Smoothed;
  /** Dips to silence while the output mode changes. */
  dip: GainNode;
  convolver: ConvolverNode;
  /** Test tones: past the pause duck, so they can be heard in the pause menu. */
  tone: GainNode;
  toneGain: Smoothed;
  out: OutputGraph;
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
  private wantedMode: OutputMode = 'headphones';
  /** Set when the browser refused the channels, so surround isn't offered again. */
  private surroundRefused = false;
  private makeSpatializer: SpatializerFactory = spatializerFactory('headphones', null);
  private switchTimer: ReturnType<typeof setTimeout> | undefined;
  /** Ends the test tone that is playing. */
  private stopTone: (() => void) | null = null;
  private readonly busVolumes: Record<VolumeBus, number> = { stage: 1, music: 1, voices: 1, ambience: 1 };
  private readonly beds: AmbienceBed[] = [];
  private pose: ListenerPose = { pos: { x: 0, y: 0, z: 0 }, fwd: { x: 0, y: 0, z: -1 } };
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

  addBed(def: BedDef): void {
    this.beds.push(new AmbienceBed(def));
  }

  /** Channels surround would use on this device, or null if it isn't available (or not known yet). */
  get surroundAvailable(): SurroundChannels | null {
    return this.graph && !this.surroundRefused ? surroundChannels(this.graph.ctx.destination.maxChannelCount) : null;
  }

  /** The mode in use: a surround setting falls back to stereo speakers where there is no surround device. */
  get outputMode(): OutputMode {
    return usableMode(this.wantedMode, this.surroundAvailable);
  }

  /** Surround is set, but this device doesn't offer it. */
  get surroundMissing(): boolean {
    return this.graph !== null && this.wantedMode === 'surround' && this.surroundAvailable === null;
  }

  /** Change the output mode while playing: a short dip, never a click (plan §3.5). */
  setOutputMode(mode: OutputMode): void {
    this.wantedMode = mode;
    const g = this.graph;
    if (!g) return;
    clearTimeout(this.switchTimer);
    this.stopTone?.();
    g.dip.gain.setTargetAtTime(0, g.ctx.currentTime, SWITCH_TAU_S);
    this.switchTimer = setTimeout(() => {
      this.rebuildOutput(g);
      g.dip.gain.setTargetAtTime(1, g.ctx.currentTime, SWITCH_TAU_S);
    }, SWITCH_MS);
  }

  private rebuildOutput(g: Graph): void {
    let channels = this.outputMode === 'surround' ? this.surroundAvailable : null;
    if (!setDestinationChannels(g.ctx, channels) && channels !== null) {
      this.surroundRefused = true;
      channels = null;
      setDestinationChannels(g.ctx, null);
    }
    if (channels !== g.out.channels) {
      const old = g.out;
      g.dip.disconnect();
      g.convolver.disconnect();
      if (old.subwoofer) g.buses.stage.focus.disconnect(old.subwoofer.input);
      for (const s of [old.limiter, old.bedSpread, old.reverbSpread, old.subwoofer]) s?.disconnect();
      g.out = this.buildOutput(g, channels);
      for (const b of this.beds) b.reconnect(g.out.bedSpread.input);
    }
    this.makeSpatializer = spatializerFactory(this.outputMode, channels);
    for (const s of this.sources) s.respatialize(g.ctx, g.buses[busFor(s.def.category)].volume, this.makeSpatializer, this.pose);
  }

  private buildOutput(g: Pick<Graph, 'ctx' | 'dip' | 'convolver' | 'buses' | 'master'>, channels: SurroundChannels | null): OutputGraph {
    const { ctx } = g;
    const limiter = createLimiter(ctx, this.config!.limiter, channels);
    g.dip.connect(limiter.input);
    limiter.output.connect(ctx.destination);
    const bedSpread = createSpread(ctx, channels);
    bedSpread.output.connect(g.buses.ambience.volume);
    const reverbSpread = createSpread(ctx, channels);
    g.convolver.connect(reverbSpread.input);
    reverbSpread.output.connect(g.master);
    const subwoofer = channels === null ? null : createSubwooferSend(ctx, channels);
    if (subwoofer) {
      g.buses.stage.focus.connect(subwoofer.input);
      subwoofer.output.connect(g.master);
    }
    return { channels, limiter, bedSpread, reverbSpread, subwoofer };
  }

  busVolume(bus: VolumeBus): number {
    return this.busVolumes[bus];
  }

  /** Volume of one kind of sound, 0..1 (perceptual: squared), on top of the master volume. */
  setBusVolume(bus: VolumeBus, v: number): void {
    this.busVolumes[bus] = Math.min(1, Math.max(0, v));
    if (this.graph) this.graph.buses[bus].volumeParam.set(this.graph.ctx, this.busGain(bus));
  }

  private busGain(bus: BusName): number {
    const v = (this.busVolumes as Partial<Record<BusName, number>>)[bus] ?? 1;
    return v * v;
  }

  /**
   * A tone from the front, right, back and left in turn, through the current output mode.
   * `onStep` gets each stop's label as it sounds, then null. Changing the mode ends it.
   */
  testTone(onStep: (label: string | null) => void): void {
    const g = this.graph;
    if (!g) return;
    this.stopTone?.();
    const playing: OscillatorNode[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    const finish = () => {
      timers.forEach(clearTimeout);
      if (this.stopTone === stop) this.stopTone = null;
      onStep(null);
    };
    const stop = () => {
      // A moment later, when a mode switch has faded the output.
      for (const osc of playing) osc.stop(g.ctx.currentTime + SWITCH_MS / 1000);
      finish();
    };
    this.stopTone = stop;
    const { pos, fwd } = this.pose;
    const yaw = Math.atan2(fwd.x, -fwd.z);
    const t0 = g.ctx.currentTime + 0.05;
    for (const [i, [label, deg]] of TEST_TONE_STEPS.entries()) {
      const a = yaw + (deg * Math.PI) / 180;
      const spatializer = this.makeSpatializer(g.ctx, { x: pos.x + 2 * Math.sin(a), y: pos.y, z: pos.z - 2 * Math.cos(a) }, this.pose);
      spatializer.connect(g.tone);
      const at = t0 + i * TEST_TONE_EVERY_S;
      const env = new GainNode(g.ctx, { gain: 0 });
      env.connect(spatializer.input);
      // Three short, bright blips: easy to locate.
      const osc = new OscillatorNode(g.ctx, { type: 'square', frequency: 520 });
      for (const k of [0, 0.16, 0.32]) {
        env.gain.setTargetAtTime(0.25, at + k, 0.003);
        env.gain.setTargetAtTime(0, at + k + 0.08, 0.012);
      }
      osc.connect(env);
      osc.start(at);
      osc.stop(at + 0.6);
      osc.onended = () => {
        env.disconnect();
        spatializer.disconnect();
        if (i === TEST_TONE_STEPS.length - 1 && this.stopTone === stop) finish();
      };
      playing.push(osc);
      timers.push(setTimeout(() => onStep(label), (at - g.ctx.currentTime) * 1000));
    }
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
    this.pose = { pos: { ...pos }, fwd: { x: fwd.x, y: fwd.y, z: fwd.z } };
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
        const bus = busFor(s.def.category);
        const send = this.busGain(bus);
        if (!s.active) s.activate(g.ctx, g.buses[bus].volume, g.buses.reverb.volume, this.makeSpatializer, this.pose, send);
        s.update(g.ctx, this.pose, dt, this.dopplerLimit, send);
      } else if (s.active) s.virtualize(g.ctx);
    }
    for (const b of this.beds) {
      if (!b.requested && b.def.level() > 0) this.loadBed(b, g);
      b.update(g.ctx, g.out.bedSpread.input);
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
    this.graph.toneGain.set(this.graph.ctx, this.masterLevel(), 0.05);
  }

  private loadSource(s: PositionalSource, g: Graph): void {
    const r = this.resolveEntry(s.def.audioId);
    if (!r) {
      this.errors.push(`No audio entry "${s.def.audioId}" for source ${s.def.id}`);
      return;
    }
    this.load(r, g, (buf) => {
      if (buf.numberOfChannels !== 1 && s.def.channel === undefined) console.warn(`Positional source ${s.def.id}: audio "${s.def.audioId}" has ${buf.numberOfChannels} channels; positional sources must be mono`);
      s.buffer = buf;
    });
  }

  private loadBed(b: AmbienceBed, g: Graph): void {
    b.requested = true;
    const r = this.resolveEntry(b.def.audioId);
    if (!r) this.errors.push(`No audio entry "${b.def.audioId}" for bed ${b.def.id}`);
    else this.load(r, g, (buf) => { b.buffer = buf; });
  }

  private load(r: { entry: AudioEntry; base: string }, g: Graph, use: (buf: AudioBuffer) => void): void {
    g.assets.load(r.entry, r.base).then(use, (e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      this.errors.push(msg);
      console.error(msg);
    });
  }

  private build(ctx: AudioContext): Graph {
    const cfg = this.config;
    if (!cfg) throw new Error('AudioEngine.configure() must run before start()');
    const duck = new GainNode(ctx, { gain: this.paused ? dbToGain(cfg.pause_duck_db) : 1 });
    const master = new GainNode(ctx, { gain: this.masterLevel() });
    const dip = new GainNode(ctx);
    master.connect(duck).connect(dip);
    const tone = new GainNode(ctx, { gain: this.masterLevel() });
    tone.connect(dip);
    const buses = {} as Record<BusName, Bus>;
    for (const name of BUSES) {
      const volume = new GainNode(ctx, { gain: this.busGain(name) });
      const focus = new GainNode(ctx, { gain: 1 });
      volume.connect(focus);
      buses[name] = { volume, volumeParam: new Smoothed(volume.gain), focus };
    }
    // Reverb: the bus volume feeds the convolver; its output goes to master.
    const convolver = new ConvolverNode(ctx);
    const [l, r] = makeImpulseResponse(ctx.sampleRate, cfg.reverb.decay, cfg.reverb.early_ms, cfg.reverb.seed);
    const ir = new AudioBuffer({ numberOfChannels: 2, length: l.length, sampleRate: ctx.sampleRate });
    ir.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
    ir.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
    convolver.buffer = ir;
    for (const name of BUSES) {
      if (name === 'reverb') buses.reverb.focus.connect(convolver);
      else buses[name].focus.connect(master);
    }
    const base = { ctx, buses, master, dip, convolver };
    let channels = this.wantedMode === 'surround' ? surroundChannels(ctx.destination.maxChannelCount) : null;
    if (channels !== null && !setDestinationChannels(ctx, channels)) {
      this.surroundRefused = true;
      channels = null;
      setDestinationChannels(ctx, null);
    }
    this.makeSpatializer = spatializerFactory(usableMode(this.wantedMode, channels), channels);
    return {
      ...base,
      out: this.buildOutput(base, channels),
      tone,
      toneGain: new Smoothed(tone.gain),
      masterGain: new Smoothed(master.gain),
      pauseDuck: new Smoothed(duck.gain),
      listener: new Listener(ctx),
      assets: new AudioAssets(ctx, this.fetchBinary, (mime) => document.createElement('audio').canPlayType(mime) !== ''),
    };
  }
}
