import type { ContentRegistry } from '../content/registry.ts';
import type { SimEvent } from '../sim/events.ts';

export interface Toast {
  title: string;
  text?: string;
}

/** What to tell the player about a quest or item event; null for anything else. */
export function toastFor(e: SimEvent, registry: Pick<ContentRegistry, 'quests' | 'items'>): Toast | null {
  const quest = (id: string) => registry.quests.find((q) => q.id === id);
  const item = (id: string) => registry.items.find((i) => i.id === id)?.name ?? id;
  switch (e.type) {
    case 'questStarted': {
      const q = quest(e.quest);
      return { title: `Quest started: ${q?.title ?? e.quest}`, text: q?.objectives[0]?.text ?? '' };
    }
    case 'questObjective': {
      const q = quest(e.quest);
      return { title: q?.title ?? e.quest, text: q?.objectives.find((o) => o.id === e.objective)?.text ?? '' };
    }
    case 'questDone': return { title: `Quest done: ${quest(e.quest)?.title ?? e.quest}` };
    case 'itemGained': return { title: `${e.pickedUp ? 'Picked up' : 'You got'}: ${item(e.item)}` };
    case 'itemLost': return { title: `Handed over: ${item(e.item)}` };
    default: return null;
  }
}

const SHOW_MS = 7000;
const FADE_MS = 400;

/** Quest and item messages, stacked at the top right; each fades out by itself. */
export class QuestToasts {
  private readonly el = document.createElement('div');
  private readonly registry: ContentRegistry;

  constructor(registry: ContentRegistry) {
    this.registry = registry;
    this.el.className = 'toasts';
    this.el.setAttribute('role', 'status');
    document.body.append(this.el);
  }

  handle(e: SimEvent): void {
    const t = toastFor(e, this.registry);
    if (!t) return;
    const box = document.createElement('div');
    box.className = 'toast';
    const title = document.createElement('strong');
    title.textContent = t.title;
    box.append(title);
    if (t.text) {
      const text = document.createElement('div');
      text.textContent = t.text;
      box.append(text);
    }
    this.el.append(box);
    setTimeout(() => box.classList.add('gone'), SHOW_MS);
    setTimeout(() => box.remove(), SHOW_MS + FADE_MS);
  }
}
