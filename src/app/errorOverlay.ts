import { formatError, type ContentError } from '../content/errors.ts';

/**
 * Lists every content problem grouped by pack and file (textContent only: messages can
 * contain mod-supplied strings). Resolves true if the player chooses "Continue anyway"
 * (dev builds only; broken entries are skipped).
 */
export function showErrorOverlay(errors: readonly ContentError[], allowContinue: boolean): Promise<boolean> {
  const el = document.createElement('div');
  el.className = 'error-overlay';
  const h2 = document.createElement('h2');
  h2.textContent = `Content problems (${errors.length})`;
  el.append(h2);

  const groups = new Map<string, ContentError[]>();
  for (const e of errors) {
    const key = `${e.pack}/${e.file}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  for (const [file, list] of groups) {
    const h3 = document.createElement('h3');
    h3.textContent = file;
    const ul = document.createElement('ul');
    for (const e of list) {
      const li = document.createElement('li');
      li.textContent = formatError(e);
      ul.append(li);
    }
    el.append(h3, ul);
  }
  document.body.append(el);
  for (const e of errors) console.error(formatError(e));

  return new Promise((resolve) => {
    if (!allowContinue) return;
    const btn = document.createElement('button');
    btn.textContent = 'Continue anyway (skips broken entries)';
    btn.addEventListener('click', () => {
      el.remove();
      resolve(true);
    });
    el.append(btn);
  });
}
