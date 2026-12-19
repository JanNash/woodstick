/** Minimal version range check for mod.yaml `game_version` (e.g. ">=0.1 <0.2", "0.1.x", "*"). */
export function satisfies(version: string, range: string): boolean {
  const v = parse(version);
  if (!v) return false;
  const parts = range.trim().split(/\s+/);
  return parts.every((p) => {
    if (p === '*' || p === '') return true;
    const m = /^(>=|<=|>|<|=)?(.+)$/.exec(p);
    if (!m) return false;
    const op = m[1] ?? '=';
    const raw = m[2] ?? '';
    if (/x|\*/.test(raw)) {
      const segs = raw.split('.');
      return segs.every((s, i) => s === 'x' || s === '*' || Number(s) === v[i]);
    }
    const r = parse(raw);
    if (!r) return false;
    const c = compare(v, r);
    switch (op) {
      case '>=': return c >= 0;
      case '<=': return c <= 0;
      case '>': return c > 0;
      case '<': return c < 0;
      default: return c === 0;
    }
  });
}

function parse(s: string): [number, number, number] | null {
  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(s);
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}

function compare(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
}
