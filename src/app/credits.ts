import type { ContentRegistry } from '../content/registry.ts';
import { LICENSE_URLS, type AudioEntry } from '../content/schemas/audio.ts';

export interface Credit {
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  url?: string | undefined;
  /** What was changed, as the CC licences ask to say. */
  modified?: string | undefined;
}

export interface CreditGroup {
  pack: string;
  credits: Credit[];
  /** Sounds made by this project's own generator (CC0): counted, not listed. */
  generated: number;
}

/** Credits from the audio manifests of all loaded packs, in load order. A recording used twice is listed once. */
export function creditGroups(registry: ContentRegistry): CreditGroup[] {
  const audio = registry.list<AudioEntry>('audio').map(([, e]) => e);
  return registry.packs.flatMap((pack) => {
    const sources = audio.filter((e) => e.origin.pack === pack.id).map((e) => e.value.source);
    if (sources.length === 0) return [];
    const seen = new Map<string, Credit>();
    for (const s of sources) {
      if (s.generated) continue;
      const c: Credit = { title: s.title, author: s.author, license: s.license, licenseUrl: LICENSE_URLS[s.license], url: s.url, modified: s.modified };
      seen.set(JSON.stringify(c), c);
    }
    return [{ pack: pack.name, credits: [...seen.values()], generated: sources.filter((s) => s.generated).length }];
  });
}

/**
 * The credits panel and the button that opens it, for a screen's overlay (textContent only:
 * mods supply these texts). `close` also runs when the screen goes away.
 */
export function createCredits(groups: readonly CreditGroup[]): { button: HTMLButtonElement; panel: HTMLElement; close(): void } {
  const add = <K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text = ''): HTMLElementTagNameMap[K] => {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  };
  const link = (parent: HTMLElement, text: string, href: string) => {
    const a = add(parent, 'a', text);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  };

  const panel = document.createElement('div');
  panel.className = 'credits';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Credits');
  panel.hidden = true;
  add(panel, 'h2', 'Credits');
  const body = add(panel, 'div');
  body.className = 'credits-body';
  add(body, 'p', 'The sounds you hear, by pack.');
  for (const g of groups) {
    add(body, 'h3', g.pack);
    const list = add(body, 'ul');
    for (const c of g.credits) {
      const li = add(list, 'li');
      if (c.url) link(li, c.title, c.url);
      else li.append(c.title);
      li.append(` by ${c.author}, `);
      link(li, c.license, c.licenseUrl);
      if (c.modified) li.append(`. Changes: ${c.modified}`);
    }
    if (g.generated > 0) {
      const li = add(list, 'li', `${g.generated} placeholder ${g.generated === 1 ? 'sound' : 'sounds'} generated for Woodstick, `);
      link(li, 'CC0-1.0', LICENSE_URLS['CC0-1.0']);
    }
  }
  const back = add(panel, 'button', 'Back');
  back.type = 'button';
  back.className = 'resume';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'credits-button';
  button.textContent = 'Credits';

  const close = () => { panel.hidden = true; };
  // On the start screen a click anywhere enters the game; not from here.
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    panel.hidden = false;
    back.focus();
  });
  panel.addEventListener('click', (e) => e.stopPropagation());
  back.addEventListener('click', () => {
    close();
    button.focus();
  });
  return { button, panel, close };
}
