import { describe, expect, it } from 'vitest';
import { fetchText } from '../../src/app/fetchText.ts';
import { FileNotFound } from '../../src/content/errors.ts';

const fake = (status: number, type: string, body = 'x') =>
  (async () => new Response(body, { status, headers: { 'content-type': type } })) as unknown as typeof fetch;

describe('browser fetchText', () => {
  it('returns text for a normal response', async () => {
    await expect(fetchText('mods/base/mod.yaml', fake(200, 'text/yaml', 'id: base'))).resolves.toBe('id: base');
  });
  it('treats an SPA fallback (200 text/html for a .yaml) as not found', async () => {
    await expect(fetchText('mods/base/npcs/nope.yaml', fake(200, 'text/html', '<!doctype html>'))).rejects.toBeInstanceOf(FileNotFound);
  });
  it('treats 404 as not found', async () => {
    await expect(fetchText('mods/x/mod.yaml', fake(404, 'text/plain'))).rejects.toBeInstanceOf(FileNotFound);
  });
  it('other HTTP errors are not "not found"', async () => {
    const p = fetchText('mods/x/mod.yaml', fake(500, 'text/plain'));
    await expect(p).rejects.toThrow('HTTP 500');
    await expect(p).rejects.not.toBeInstanceOf(FileNotFound);
  });
});
