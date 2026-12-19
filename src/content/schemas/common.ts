import { z } from 'zod';
import { TIME_PATTERN } from '../time.ts';

export const Id = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/, 'Use lowercase letters, digits, _ and - (e.g. "tent_07")');
export const FestivalTime = z.string().regex(TIME_PATTERN, 'Expected a festival time like "Sat 19:00" (Fri–Mon, 24 h)');
export const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected a colour like "#c9a36b"');
export const RelPath = z.string().regex(/^(?!\/)(?!.*\.\.)[A-Za-z0-9_\-./]+$/, 'Expected a relative path inside the pack (no "..")');
/** A 2D point on the ground, world metres. */
export const XZ = z.strictObject({ x: z.number(), z: z.number() });
export const Decibels = z.number().max(24);
