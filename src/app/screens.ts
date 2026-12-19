/** Start screen and pause menu (plain DOM, textContent only). */
export interface Screen {
  el: HTMLElement;
  show(): void;
  hide(): void;
  setMessage(text: string): void;
}

function makeOverlay(title: string, message: string, hint: string): Screen {
  const el = document.createElement('div');
  el.className = 'overlay';
  const h1 = document.createElement('h1');
  h1.textContent = title;
  const p = document.createElement('p');
  p.textContent = message;
  const small = document.createElement('p');
  small.className = 'hint';
  small.textContent = hint;
  el.append(h1, p, small);
  document.body.append(el);
  return {
    el,
    show: () => { el.hidden = false; },
    hide: () => { el.hidden = true; },
    setMessage: (text: string) => { p.textContent = text; },
  };
}

export const createStartScreen = (): Screen =>
  makeOverlay('Woodstick', 'Click to enter', 'Headphones recommended · WASD to walk · Shift to run · Esc to pause');

export function createPauseMenu(): Screen {
  const s = makeOverlay('Paused', 'Click to resume', 'Esc releases the mouse');
  s.hide();
  return s;
}
