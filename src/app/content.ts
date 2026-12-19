import { loadContent, type LoadResult } from '../content/loader.ts';
import { fetchText } from './fetchText.ts';

/** Browser content load: index.json plus `?mods=` pack URLs (comma-separated). */
export function loadBrowserContent(): Promise<LoadResult> {
  const extra = new URLSearchParams(location.search).get('mods');
  return loadContent({
    modsRoot: `${import.meta.env.BASE_URL}mods/`,
    fetchText: (p) => fetchText(p),
    extraPacks: extra ? extra.split(',').map((s) => s.trim()).filter(Boolean) : [],
  });
}
