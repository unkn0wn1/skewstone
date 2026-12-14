/** A post-login redirect target is safe only if it is a path on this site: one leading slash, not "//" or "/\\" (which browsers read as another host). */
export function safeNext(next: unknown): string | null {
  return typeof next === 'string' && /^\/(?![\/\\])/.test(next) ? next : null
}
