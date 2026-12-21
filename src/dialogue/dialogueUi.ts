import type { DialogueStep } from './inkRunner.ts';

/**
 * Dialogue panel (plan M8): the conversation so far, then numbered choices (1–4 keys or a
 * click), or "Leave" when the story has ended. Presentation only: the app runs the story
 * and sends commands.
 */
export class DialogueUi {
  readonly el: HTMLDivElement;
  private readonly log: HTMLDivElement;
  private readonly choices: HTMLOListElement;
  private readonly hint: HTMLDivElement;
  private choiceHandler: (index: number) => void = () => {};
  private leaveHandler: () => void = () => {};
  private count = 0;
  private ended = false;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'dialogue';
    this.el.hidden = true;
    this.log = document.createElement('div');
    this.log.className = 'dialogue-log';
    this.choices = document.createElement('ol');
    this.choices.className = 'dialogue-choices';
    this.hint = document.createElement('div');
    this.hint.className = 'dialogue-hint';
    this.el.append(this.log, this.choices, this.hint);
    document.body.appendChild(this.el);
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  onChoice(fn: (index: number) => void): void {
    this.choiceHandler = fn;
  }

  onLeave(fn: () => void): void {
    this.leaveHandler = fn;
  }

  start(): void {
    this.log.replaceChildren();
    this.el.hidden = false;
  }

  /** Echo the player's pick into the log. */
  said(text: string): void {
    this.addLine('You', text, true);
  }

  /** Show one step: its lines, then its choices or the way out. */
  show(step: DialogueStep, nameOf: (speaker: string) => string): void {
    for (const l of step.lines) this.addLine(nameOf(l.speaker), l.text, false);
    this.count = step.choices.length;
    this.ended = step.ended;
    this.choices.replaceChildren();
    step.choices.forEach((text, i) => this.choices.append(this.button(`${i + 1}. ${text}`, () => this.choiceHandler(i))));
    if (step.ended) this.choices.append(this.button('Leave', () => this.leaveHandler()));
    this.hint.textContent = step.ended ? 'E or Enter: leave' : step.choices.length > 4 ? 'Click a reply · E: leave' : '1–4 or click: reply · E: leave';
  }

  /** The player's parting words are on screen; no more replies, the panel closes shortly. */
  parting(): void {
    this.count = 0;
    this.ended = false;
    this.choices.replaceChildren();
    this.hint.textContent = '';
  }

  /** Keyboard: 1–4 pick a reply; E leaves at any time, Enter once the story has ended. Returns true if handled. */
  key(code: string): boolean {
    const m = /^(?:Digit|Numpad)([1-4])$/.exec(code);
    if (m && Number(m[1]) <= this.count) {
      this.choiceHandler(Number(m[1]) - 1);
      return true;
    }
    if (code === 'KeyE' || (this.ended && (code === 'Enter' || code === 'NumpadEnter'))) {
      this.leaveHandler();
      return true;
    }
    return false;
  }

  hide(): void {
    this.el.hidden = true;
  }

  private addLine(who: string, text: string, player: boolean): void {
    const p = document.createElement('p');
    if (player) p.className = 'you';
    const b = document.createElement('b');
    b.textContent = `${who}: `;
    p.append(b, text);
    this.log.append(p);
    while (this.log.childElementCount > 8) this.log.firstElementChild?.remove();
  }

  private button(label: string, fn: () => void): HTMLLIElement {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.textContent = label;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    li.append(btn);
    return li;
  }
}
