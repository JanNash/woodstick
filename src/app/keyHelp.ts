/**
 * "/" toggles a list of every key binding. Keep this list in step with the handlers in
 * boot.ts and input/keyboardMouse.ts. Bindings use physical key positions (e.code), so on a
 * non-QWERTY layout a letter may sit elsewhere (e.g. Y is where German keyboards have Z).
 */
interface Binding {
  keys: string;
  action: string;
  /** Only with the cheat code or in a dev build (cheats.ts). */
  cheat?: boolean;
}

export const KEY_BINDINGS: readonly Binding[] = [
  { keys: 'W A S D', action: 'Walk' },
  { keys: 'Shift', action: 'Run' },
  { keys: 'Mouse', action: 'Look around' },
  { keys: 'E', action: 'Talk to the person or pick up the thing you look at' },
  { keys: '1–4 / click', action: 'Reply in a conversation (E leaves)' },
  { keys: 'P', action: 'Pause menu (time, volume, sound settings)' },
  { keys: 'L', action: 'Free the mouse' },
  { keys: 'M', action: 'Mute / unmute' },
  { keys: 'H / F3', action: 'Debug HUD (mouse wheel scrolls it)' },
  { keys: '/', action: 'This list' },
  { keys: 'T / ⇧T', action: 'Festival time +1 h / −1 h', cheat: true },
  { keys: 'N / ⇧N', action: 'Next / previous act start or end', cheat: true },
  { keys: '[ / ]', action: 'Halve / double the time speed', cheat: true },
  { keys: 'O', action: 'Stop / restart the clock', cheat: true },
  { keys: 'R', action: 'Reset the clock to the start time and default speed', cheat: true },
  { keys: 'G', action: '10× walking speed', cheat: true },
  { keys: 'F', action: 'Fly mode (E or Space up, Q down)', cheat: true },
  { keys: 'Y', action: 'Always day (light as at 13:00)', cheat: true },
  { keys: 'B', action: '200 test figures (performance)', cheat: true },
  { keys: 'C', action: 'Manual-check list', cheat: true },
];

export function installKeyHelp(): { showCheats(): void } {
  const el = document.createElement('div');
  el.className = 'key-help';
  el.hidden = true;
  const title = document.createElement('h2');
  title.textContent = 'Keys';
  const table = document.createElement('table');
  const addRow = (b: Binding) => {
    const tr = table.insertRow();
    const k = tr.insertCell();
    k.className = 'k';
    k.textContent = b.keys;
    tr.insertCell().textContent = b.action + (b.cheat ? '  (cheat)' : '');
  };
  for (const b of KEY_BINDINGS) if (!b.cheat) addRow(b);
  el.append(title, table);
  document.body.appendChild(el);
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    // e.key, not e.code: "/" is Shift+7 on German layouts.
    if (e.key === '/') {
      e.preventDefault(); // Firefox quick find
      el.hidden = !el.hidden;
    }
  });
  return {
    showCheats: () => {
      for (const b of KEY_BINDINGS) if (b.cheat) addRow(b);
    },
  };
}
