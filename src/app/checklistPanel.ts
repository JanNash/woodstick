import { milestones, type Check } from './checks.ts';

const TICKS_KEY = 'woodstick.checks';
const MILESTONE_KEY = 'woodstick.checks.milestone';
const OPEN_KEY = 'woodstick.checks.open';

/**
 * Dev checklist (C): the manual checks of one milestone with tick boxes and
 * Go buttons. Ticks survive reloads. It can be clicked while the mouse is free (paused).
 */
export class ChecklistPanel {
  readonly el = document.createElement('div');
  private readonly list = document.createElement('div');
  private readonly select = document.createElement('select');
  private readonly count = document.createElement('span');
  private readonly ticks: Record<string, boolean>;
  private readonly checks: readonly Check[];
  private readonly onGo: (check: Check) => void;

  constructor(checks: readonly Check[], onGo: (check: Check) => void, current: string | null = null) {
    this.checks = checks;
    this.onGo = onGo;
    this.ticks = JSON.parse(localStorage.getItem(TICKS_KEY) ?? '{}') as Record<string, boolean>;
    this.el.className = 'checklist';
    this.el.hidden = localStorage.getItem(OPEN_KEY) !== '1';
    const head = document.createElement('div');
    head.className = 'checklist-head';
    const title = document.createElement('strong');
    title.textContent = 'Checks';
    const ms = milestones(checks);
    for (const m of ms) this.select.append(new Option(m, m));
    const stored = localStorage.getItem(MILESTONE_KEY);
    this.select.value = stored && ms.includes(stored) ? stored : current && ms.includes(current) ? current : (ms.at(-1) ?? '');
    this.select.addEventListener('change', () => {
      localStorage.setItem(MILESTONE_KEY, this.select.value);
      this.render();
    });
    const hint = document.createElement('div');
    hint.className = 'checklist-hint';
    hint.textContent = 'L frees the mouse to tick · Go jumps there and looks again';
    head.append(title, this.select, this.count);
    this.el.append(head, hint, this.list);
    document.body.append(this.el);
    this.render();
  }

  /** Show or hide; remembered across reloads. */
  toggle(): void {
    this.el.hidden = !this.el.hidden;
    localStorage.setItem(OPEN_KEY, this.el.hidden ? '0' : '1');
  }

  private render(): void {
    this.list.replaceChildren();
    const shown = this.checks.filter((c) => c.milestone === this.select.value);
    for (const c of shown) {
      const row = document.createElement('label');
      row.className = 'checklist-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = this.ticks[c.id] === true;
      box.addEventListener('change', () => {
        this.ticks[c.id] = box.checked;
        localStorage.setItem(TICKS_KEY, JSON.stringify(this.ticks));
        this.updateCount(shown);
      });
      const text = document.createElement('span');
      const name = document.createElement('b');
      name.textContent = `${c.id} ${c.title}`;
      text.append(name, document.createElement('br'), c.pass);
      row.append(box, text);
      if (c.go) {
        const go = document.createElement('button');
        go.type = 'button';
        go.textContent = 'Go';
        go.title = [c.go.time, c.go.place && ('id' in c.go.place ? c.go.place.id : `${c.go.place.x}, ${c.go.place.z}`)].filter(Boolean).join(' @ ');
        go.addEventListener('click', (e) => {
          e.preventDefault();
          this.onGo(c);
        });
        row.append(go);
      }
      this.list.append(row);
    }
    this.updateCount(shown);
  }

  private updateCount(shown: readonly Check[]): void {
    this.count.textContent = `${shown.filter((c) => this.ticks[c.id]).length}/${shown.length}`;
  }
}
