import { createCredits, type CreditGroup } from './credits.ts';

/** Start screen and pause menu (plain DOM, textContent only). */
export interface Screen {
  el: HTMLElement;
  show(): void;
  hide(): void;
  setMessage(text: string): void;
}

/** Short commit of this build; set by the deploy (config/deploy.yml → Dockerfile), else "dev". */
const VERSION = (import.meta.env.VITE_COMMIT as string | undefined) || 'dev';

function makeOverlay(title: string, message: string, hint: string, groups: readonly CreditGroup[]): Screen & { body: HTMLElement; message: HTMLElement } {
  const el = document.createElement('div');
  el.className = 'overlay';
  const h1 = document.createElement('h1');
  h1.textContent = title;
  const p = document.createElement('p');
  p.textContent = message;
  const body = document.createElement('div');
  body.className = 'overlay-body';
  const small = document.createElement('p');
  small.className = 'hint';
  small.textContent = hint;
  const version = document.createElement('div');
  version.className = 'version';
  version.textContent = `Version ${VERSION}`;
  const credits = createCredits(groups);
  el.append(h1, p, body, small, version, credits.button, credits.panel);
  document.body.append(el);
  return {
    el,
    body,
    message: p,
    show: () => { el.hidden = false; },
    hide: () => {
      el.hidden = true;
      credits.close();
    },
    setMessage: (text: string) => { p.textContent = text; },
  };
}

export interface StartScreen extends Screen {
  /** Offer the saved game (`when`: its festival time). Without this, a click anywhere enters. */
  offerSave(when: string, onContinue: () => void, onNew: () => void): void;
  /** Say why there is no saved game to continue. */
  setNotice(text: string): void;
}

export function createStartScreen(credits: readonly CreditGroup[]): StartScreen {
  const screen = makeOverlay('Woodstick', 'Click to enter', 'Headphones recommended · P to pause · / for all keys', credits);
  const logo = document.createElement('img');
  logo.className = 'logo';
  logo.src = `${import.meta.env.BASE_URL}logo.svg`;
  logo.alt = '';
  screen.el.prepend(logo);
  const button = (text: string, className: string, onClick: () => void) => {
    const b = document.createElement('button');
    b.className = className;
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  };
  return {
    ...screen,
    setNotice(text) {
      const p = document.createElement('p');
      p.className = 'notice';
      p.setAttribute('role', 'status');
      p.textContent = text;
      screen.body.replaceChildren(p);
    },
    offerSave(when, onContinue, onNew) {
      screen.el.classList.add('pause');
      const choose = () => {
        screen.setMessage(`Welcome back! You were here on ${when}.`);
        const go = button('Continue', 'resume', onContinue);
        screen.body.replaceChildren(go, button('New game', 'second', confirm));
        go.focus();
      };
      const confirm = () => {
        screen.setMessage('Start over? This replaces your saved game.');
        const back = button('Keep my game', 'resume', choose);
        screen.body.replaceChildren(back, button('Start over', 'second', onNew));
        back.focus();
      };
      choose();
    },
  };
}

/** Time-scale slider stops: 0 = clock paused, 1 = real time. */
export const TIME_SCALE_STOPS = [0, 1, 2, 6, 12, 24, 60, 120, 360, 1200, 3600] as const;

export const scaleLabel = (s: number): string => (s === 0 ? 'paused' : s === 1 ? 'real time' : `${s}×`);

export interface PauseMenu extends Screen {
  /** The resume button: clicking it (a user gesture) re-requests pointer lock. */
  resumeButton: HTMLButtonElement;
  /** Show the current scale on the slider. */
  setTimeScale(scale: number): void;
  onTimeScale(fn: (scale: number) => void): void;
  /** Master volume, 0..1. */
  setVolume(v: number): void;
  onVolume(fn: (v: number) => void): void;
  /** Fill the Sound section; call it each time the menu opens (the audio device may have changed). */
  showSound(settings: SoundSettings): void;
  /** Called with what the player typed; resolves to whether the code was right. */
  onCheatCode(fn: (code: string) => Promise<boolean>): void;
  /** Replaces the code field with a note that the cheats are on, and a button if they can be turned off. */
  showCheatsOn(turnOff: (() => void) | null): void;
}

/** What the Sound section of the pause menu shows and changes. */
export interface SoundSettings {
  modes: readonly { value: string; label: string; hint: string }[];
  mode(): string;
  /** Shown until another mode is chosen, e.g. that surround isn't available. */
  notice: string | null;
  setMode(value: string): void;
  buses: readonly { id: string; label: string }[];
  busVolume(id: string): number;
  setBusVolume(id: string, v: number): void;
  /** Plays the tone; reports where it sounds now, then null. */
  testTone(onStep: (label: string | null) => void): void;
}

/** A folded-up section: output mode, volumes per kind of sound, and a direction test. */
function soundSection(): { el: HTMLDetailsElement; show(s: SoundSettings): void } {
  const el = document.createElement('details');
  el.className = 'sound';
  const summary = document.createElement('summary');
  summary.textContent = 'Sound';
  const body = document.createElement('div');
  body.className = 'sound-body';
  el.append(summary, body);
  return {
    el,
    show(s) {
      const row = document.createElement('label');
      row.className = 'setting';
      const name = document.createElement('span');
      name.textContent = 'Listening on';
      const select = document.createElement('select');
      for (const m of s.modes) select.add(new Option(m.label, m.value, false, m.value === s.mode()));
      row.append(name, select);
      const hint = document.createElement('p');
      hint.className = 'hint';
      const showHint = () => { hint.textContent = s.modes.find((m) => m.value === select.value)?.hint ?? ''; };
      showHint();
      if (s.notice !== null) hint.textContent = s.notice;
      select.addEventListener('change', () => {
        s.setMode(select.value);
        showHint();
      });
      const sliders = s.buses.map((b) => {
        const r = sliderRow(b.label, 0, 100);
        const show = () => { r.value.textContent = `${r.slider.value}%`; };
        r.slider.value = String(Math.round(s.busVolume(b.id) * 100));
        show();
        r.slider.addEventListener('input', () => {
          show();
          s.setBusVolume(b.id, Number(r.slider.value) / 100);
        });
        return r.row;
      });
      const test = document.createElement('button');
      test.type = 'button';
      test.className = 'second';
      const idle = 'Test: front, right, back, left';
      test.textContent = idle;
      test.addEventListener('click', () => {
        test.disabled = true;
        s.testTone((label) => {
          test.textContent = label ?? idle;
          test.disabled = label !== null;
        });
      });
      body.replaceChildren(row, hint, ...sliders, test);
    },
  };
}

function sliderRow(label: string, min: number, max: number): { row: HTMLLabelElement; slider: HTMLInputElement; value: HTMLSpanElement } {
  const row = document.createElement('label');
  row.className = 'setting';
  const name = document.createElement('span');
  name.textContent = label;
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = String(min);
  slider.max = String(max);
  slider.step = '1';
  const value = document.createElement('span');
  value.className = 'value';
  row.append(name, slider, value);
  return { row, slider, value };
}

export function createPauseMenu(credits: readonly CreditGroup[]): PauseMenu {
  const hint = 'Press / for all keys';
  const s = makeOverlay('Paused', 'Click Resume to continue', hint, credits);
  s.el.classList.add('pause');
  const resume = document.createElement('button');
  resume.className = 'resume';
  resume.textContent = 'Resume';

  const { row, slider, value } = sliderRow('Time', 0, TIME_SCALE_STOPS.length - 1);
  const vol = sliderRow('Volume', 0, 100);
  // Cheat code: Enter submits. Game keys ignore typing in input fields.
  const cheat = document.createElement('form');
  cheat.className = 'setting cheat';
  const code = document.createElement('input');
  code.type = 'text';
  code.placeholder = 'Cheat code';
  code.setAttribute('aria-label', 'Cheat code');
  code.autocomplete = 'off';
  code.spellcheck = false;
  const cheatNote = document.createElement('span');
  cheatNote.setAttribute('role', 'status');
  cheat.append(code, cheatNote);
  let codeListener: (text: string) => Promise<boolean> = () => Promise.resolve(false);
  cheat.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!code.value.trim()) return;
    void codeListener(code.value).then((ok) => {
      if (!ok) {
        cheatNote.textContent = 'Wrong code';
        code.select();
      }
    });
  });
  code.addEventListener('input', () => { cheatNote.textContent = ''; });
  const sound = soundSection();
  s.body.append(resume, row, vol.row, sound.el, cheat);
  let volumeListener: (v: number) => void = () => {};
  vol.slider.addEventListener('input', () => {
    vol.value.textContent = `${vol.slider.value}%`;
    volumeListener(Number(vol.slider.value) / 100);
  });

  let listener: (scale: number) => void = () => {};
  slider.addEventListener('input', () => {
    const scale = TIME_SCALE_STOPS[Number(slider.value)] ?? 1;
    value.textContent = scaleLabel(scale);
    listener(scale);
  });
  s.hide();
  return {
    ...s,
    resumeButton: resume,
    setTimeScale(scale: number) {
      let best = 0;
      TIME_SCALE_STOPS.forEach((v, i) => { if (Math.abs(Math.log1p(v) - Math.log1p(scale)) < Math.abs(Math.log1p(TIME_SCALE_STOPS[best]!) - Math.log1p(scale))) best = i; });
      slider.value = String(best);
      value.textContent = scaleLabel(scale);
    },
    onTimeScale(fn) {
      listener = fn;
    },
    setVolume(v: number) {
      vol.slider.value = String(Math.round(v * 100));
      vol.value.textContent = `${vol.slider.value}%`;
    },
    onVolume(fn) {
      volumeListener = fn;
    },
    showSound: sound.show,
    onCheatCode(fn) {
      codeListener = fn;
    },
    showCheatsOn(turnOff) {
      code.remove();
      cheatNote.textContent = 'Cheats on';
      if (!turnOff) return;
      const off = document.createElement('button');
      off.type = 'button';
      off.textContent = 'Turn off and restart';
      off.addEventListener('click', turnOff);
      cheat.append(off);
    },
  };
}
