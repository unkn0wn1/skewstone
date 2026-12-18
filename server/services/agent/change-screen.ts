// The signed-in change screen. One site keeps a plain path. With more than one, every site needs
// /s/<slug>, or a link opened from nowhere is rewritten onto the person's home site (Spencer, 17 Dec 2026).
import type { ServiceCtx } from '../context'
import { useMultisite } from '../multisite/state'

export function changeScreenPath(ctx: ServiceCtx, changeId: string): string {
  const tail = `/settings/agents/changes/${changeId}`
  const ms = useMultisite()
  if (!ms) return tail
  const n = ms.install.prepare("SELECT count(*) AS n FROM sites WHERE status = 'active'").get() as { n: number }
  if (n.n < 2) return tail
  const row = ms.install.prepare('SELECT slug FROM sites WHERE id = ?').get(ctx.siteId) as { slug: string } | undefined
  if (!row || !/^[a-z0-9-]{1,48}$/.test(row.slug)) return tail
  return `/s/${row.slug}${tail}`
}
