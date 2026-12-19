import { FileNotFound } from '../content/errors.ts';

/**
 * Browser fetchText for the content loader. Dev servers and SPA hosts answer a missing
 * path with 200 + index.html, so an HTML response for a non-.html path counts as
 * "not found" too; the browser then reports the same error as `npm run validate`.
 */
export async function fetchText(path: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const res = await fetchImpl(path, { cache: 'no-cache' });
  if (res.status === 404) throw new FileNotFound(path);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
  const type = res.headers.get('content-type') ?? '';
  if (type.startsWith('text/html') && !/\.html?$/i.test(path)) throw new FileNotFound(path);
  return res.text();
}
