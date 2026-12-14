// Replace @key with the id assigned when the picture or embed was created.

function lookup(table: ReadonlyMap<string, string>, ref: string, kind: string): string {
  const id = table.get(ref.slice(1))
  if (!id) throw new Error(`There is no ${kind} called ${ref}.`)
  return id
}

export function resolveKitValue(value: unknown, media: ReadonlyMap<string, string>, embed: ReadonlyMap<string, string>): unknown {
  if (Array.isArray(value)) return value.map((item) => resolveKitValue(item, media, embed))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [field, child] of Object.entries(value as Record<string, unknown>)) {
    if ((field === 'media' || field === 'embed') && typeof child === 'string' && child.startsWith('@')) {
      out[field] = lookup(field === 'media' ? media : embed, child, field === 'media' ? 'picture' : 'embed')
    } else out[field] = resolveKitValue(child, media, embed)
  }
  return out
}
