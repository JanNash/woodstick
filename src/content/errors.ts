/** A content problem, reported as `pack/file: path.to.field: message` (or `pack/file:line: message`). */
export interface ContentError {
  pack: string;
  file: string;
  /** Dotted field path, e.g. `schedule.1.from`. Empty for whole-file problems. */
  path?: string;
  line?: number;
  message: string;
}

export function formatError(e: ContentError): string {
  const where = `${e.pack}/${e.file}${e.line !== undefined ? `:${e.line}` : ''}`;
  return e.path ? `${where}: ${e.path}: ${e.message}` : `${where}: ${e.message}`;
}

export const joinPath = (path: readonly PropertyKey[]): string => path.map(String).join('.');
