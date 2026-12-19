import { loadContent, type LoadResult } from '../content/loader.ts';

async function fetchText(path: string): Promise<string> {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return res.text();
}

/** Browser content load: index.json plus `?mods=` pack URLs (comma-separated). */
export function loadBrowserContent(): Promise<LoadResult> {
  const extra = new URLSearchParams(location.search).get('mods');
  return loadContent({
    modsRoot: `${import.meta.env.BASE_URL}mods/`,
    fetchText,
    extraPacks: extra ? extra.split(',').map((s) => s.trim()).filter(Boolean) : [],
  });
}
