/**
 * Standalone speaker test (plan M10), for a friend with a 5.1 or 7.1 setup: no game, no
 * content packs. It uses the game's own output code, so a pass here counts for the game.
 */
import { createLimiter, setDestinationChannels, type Stage } from '../audio/output.ts';
import { spatializerFactory } from '../audio/spatializers/index.ts';
import { LAYOUTS, LFE_CHANNEL, type SurroundChannels } from '../audio/spatializers/vbap.ts';
import { diagnosticsText } from './diagnostics.ts';

type Mode = 2 | SurroundChannels;
const MODE_NAMES: Record<Mode, string> = { 2: 'Stereo', 6: 'Surround 5.1', 8: 'Surround 7.1' };
const STEREO = [{ channel: 0, label: 'Left' }, { channel: 1, label: 'Right' }];
const speakersFor = (mode: Mode): readonly { channel: number; label: string }[] => (mode === 2 ? STEREO : LAYOUTS[mode]);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = className;
  return e;
}

const app = document.getElementById('app')!;
const start = el('button', 'Start', 'main');
app.append(
  el('h1', 'Woodstick speaker test'),
  el('p', 'This checks whether each sound comes out of the right speaker. It takes about two minutes. Turn the volume down first, then up until it is comfortable.'),
  start,
);
start.addEventListener('click', () => {
  start.remove();
  void run(new AudioContext());
});

async function run(ctx: AudioContext): Promise<void> {
  await ctx.resume();
  const max = ctx.destination.maxChannelCount;
  let mode: Mode = max >= 8 ? 8 : max >= 6 ? 6 : 2;
  let limiter: Stage | null = null;
  let heard = new Map<number, string>();
  /** Stops whatever plays now. */
  let stop = () => {};

  const modes = el('div');
  const list = el('div');
  const circle = el('div', '', 'row');
  const report = el('pre');
  const copy = el('button', 'Copy results', 'main');
  const copied = el('span');
  copied.setAttribute('role', 'status');

  const showReport = () => {
    report.textContent = diagnosticsText({
      browser: navigator.userAgent,
      maxChannelCount: max,
      channelCount: ctx.destination.channelCount,
      sampleRate: ctx.sampleRate,
      layout: MODE_NAMES[mode],
      heard: speakersFor(mode).map((s) => ({ ...s, answer: heard.get(s.channel) ?? '' })),
    });
  };

  const useMode = (m: Mode) => {
    stop();
    limiter?.disconnect();
    let channels = m === 2 ? null : m;
    if (!setDestinationChannels(ctx, channels) && channels !== null) {
      channels = null;
      setDestinationChannels(ctx, null);
    }
    mode = channels ?? 2;
    limiter = createLimiter(ctx, { threshold_db: -6, ratio: 8 }, channels);
    limiter.output.connect(ctx.destination);
    heard = new Map();
    showModes();
    showSpeakers();
    showReport();
  };

  const showModes = () => {
    modes.replaceChildren(...([2, 6, 8] as const).map((m) => {
      const label = el('label', '', 'mode');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'mode';
      input.checked = m === mode;
      input.disabled = m > max;
      input.addEventListener('change', () => useMode(m));
      label.append(input, el('span', ` ${MODE_NAMES[m]}${m > max ? ' (not available on this device)' : ''}`));
      return label;
    }));
  };

  /** Three bursts from one channel, straight to that speaker; resolves when they are over. */
  const burst = (channel: number): Promise<void> => {
    stop();
    const merge = new ChannelMergerNode(ctx, { numberOfInputs: mode });
    const env = new GainNode(ctx, { gain: 0 });
    // The subwoofer only plays low notes.
    const osc = new OscillatorNode(ctx, channel === LFE_CHANNEL && mode !== 2 ? { type: 'sine', frequency: 50 } : { type: 'square', frequency: 520 });
    const level = osc.type === 'sine' ? 0.6 : 0.2;
    const t = ctx.currentTime + 0.05;
    for (const k of [0, 0.4, 0.8]) {
      env.gain.setTargetAtTime(level, t + k, 0.005);
      env.gain.setTargetAtTime(0, t + k + 0.22, 0.02);
    }
    osc.connect(env).connect(merge, 0, channel);
    merge.connect(limiter!.input);
    osc.start(t);
    osc.stop(t + 1.2);
    return new Promise((done) => {
      osc.onended = () => {
        merge.disconnect();
        done();
      };
      stop = () => osc.stop();
    });
  };

  const showSpeakers = () => {
    const speakers = speakersFor(mode);
    const rows = speakers.map((s) => {
      const row = el('div', '', 'row speaker');
      const play = el('button', s.label);
      const select = document.createElement('select');
      select.setAttribute('aria-label', `${s.label}: which speaker did it come from?`);
      select.add(new Option('It came from…', ''));
      for (const o of [...speakers.map((x) => x.label), 'several speakers', 'nowhere']) select.add(new Option(o, o));
      select.addEventListener('change', () => {
        heard.set(s.channel, select.value);
        showReport();
      });
      const sound = async () => {
        row.classList.add('playing');
        await burst(s.channel);
        row.classList.remove('playing');
      };
      play.addEventListener('click', () => void sound());
      row.append(play, select);
      return { row, sound };
    });
    const all = el('button', 'Play all in turn');
    all.addEventListener('click', () => void (async () => {
      all.disabled = true;
      for (const r of rows) await r.sound();
      all.disabled = false;
    })());
    list.replaceChildren(all, ...rows.map((r) => r.row));
  };

  // A sound walking once around the listener, clockwise from the front.
  const SVG = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '-60 -60 120 120');
  const shape = (name: string, attrs: Record<string, string | number>) => {
    const e = document.createElementNS(SVG, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    svg.append(e);
    return e;
  };
  shape('circle', { r: 45, fill: 'none', stroke: '#6b5638' });
  shape('path', { d: 'M0 -9 L7 8 L-7 8 Z', fill: '#f1e6d0' });
  shape('text', { y: -51, fill: '#f1e6d0', 'font-size': 8, 'text-anchor': 'middle' }).textContent = 'front';
  const dot = shape('circle', { r: 5, cy: -45, fill: '#f4b860' });
  const SECONDS = 12;
  const walk = el('button', 'Walk once around me');
  walk.addEventListener('click', () => {
    stop();
    walk.disabled = true;
    const pose = { pos: { x: 0, y: 0, z: 0 }, fwd: { x: 0, y: 0, z: -1 } };
    const at = (t: number) => {
      const a = (2 * Math.PI * t) / SECONDS;
      return { x: 3 * Math.sin(a), y: 0, z: -3 * Math.cos(a) };
    };
    const spatializer = spatializerFactory('headphones', mode === 2 ? null : mode)(ctx, at(0), pose);
    spatializer.connect(limiter!.input);
    const env = new GainNode(ctx, { gain: 0.15 });
    env.connect(spatializer.input);
    const osc = new OscillatorNode(ctx, { type: 'square', frequency: 330 });
    // A soft pulse eight times a second: easier to place than a steady tone.
    const pulse = new OscillatorNode(ctx, { type: 'sine', frequency: 8 });
    const depth = new GainNode(ctx, { gain: 0.15 });
    pulse.connect(depth).connect(env.gain);
    osc.connect(env);
    const t0 = ctx.currentTime;
    osc.start(t0);
    pulse.start(t0);
    osc.stop(t0 + SECONDS);
    pulse.stop(t0 + SECONDS);
    let playing = true;
    osc.onended = () => {
      playing = false;
      spatializer.disconnect();
      walk.disabled = false;
    };
    stop = () => osc.stop();
    const frame = () => {
      if (!playing) return;
      const p = at(ctx.currentTime - t0);
      spatializer.update(ctx, p, pose);
      dot.setAttribute('cx', String(p.x * 15));
      dot.setAttribute('cy', String(p.z * 15));
      requestAnimationFrame(frame);
    };
    frame();
  });
  circle.append(walk);

  copy.addEventListener('click', () => {
    navigator.clipboard.writeText(report.textContent ?? '').then(
      () => { copied.textContent = 'Copied. Please send it back.'; },
      () => {
        getSelection()?.selectAllChildren(report);
        copied.textContent = 'Please copy the marked text by hand.';
      },
    );
  });

  const copyRow = el('div', '', 'row');
  copyRow.append(copy, copied);
  app.append(
    el('h2', '1. Speakers'),
    el('p', max >= 6 ? `Your device offers ${max} channels.` : `Your device offers only ${max} channels. For surround, set your speakers to 5.1 or 7.1 in the system's sound settings, then reload this page.`),
    modes,
    el('h2', '2. One speaker at a time'),
    el('p', 'Press each name, listen, and choose where the sound really came from.'),
    list,
    el('h2', '3. All the way round'),
    el('p', 'The sound should follow the dot around you. In stereo, use headphones for this one.'),
    circle,
    svg,
    el('h2', '4. Send the results'),
    copyRow,
    report,
  );
  useMode(mode);
}
