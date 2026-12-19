import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { formatError } from '../../src/content/errors.ts';
import { JSON_SCHEMAS } from '../../src/content/schemas/index.ts';
import { parseFestivalTime, formatFestivalTime } from '../../src/content/time.ts';
import { loadContentFromDisk } from '../../tools/nodeContent.ts';

describe('base content', () => {
  it('passes validation, including Ink compilation of every file', async () => {
    const { errors, registry } = await loadContentFromDisk();
    expect(errors.map(formatError)).toEqual([]);
    expect(registry.compiledDialogue.size).toBe(registry.list('dialogue').length);
  });
});

describe('JSON Schema generation', () => {
  it.each(Object.keys(JSON_SCHEMAS))('%s converts (recursive conditions via $ref)', (name) => {
    const json = z.toJSONSchema(JSON_SCHEMAS[name]!, { io: 'input', unrepresentable: 'any', cycles: 'ref' });
    expect(json).toHaveProperty('type');
  });
});

describe('festival time', () => {
  it('parses days Fri–Mon from Friday 00:00', () => {
    expect(parseFestivalTime('Fri 00:00')).toBe(0);
    expect(parseFestivalTime('Sat 19:00')).toBe(86400 + 19 * 3600);
    expect(parseFestivalTime('Mon 09:05')).toBe(3 * 86400 + 9 * 3600 + 300);
    expect(() => parseFestivalTime('Tue 10:00')).toThrow();
    expect(formatFestivalTime(parseFestivalTime('Sun 02:30'))).toBe('Sun 02:30');
  });
});
