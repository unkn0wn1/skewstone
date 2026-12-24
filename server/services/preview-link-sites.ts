// Preview links on the preview host (multisite): the address is only /s/<secret>, so the site a link belongs to is
// found through an index in install.db, secret hash to site id. Like domains, which map a hostname to its site there.
// The index only picks the site. Whether the link still works is decided by resolvePreviewLink on that site, so revoked
// and expired links can stay indexed and an undo that revives a link needs no index change.
import { createHash } from 'node:crypto'
import type { H3Event } from 'h3'
import { activeSites, pinSiteToEvent } from './site-pool'
import { useMultisite, type Multisite } from './multisite/state'
import type { ServiceCtx } from './context'

export function indexPreviewLink(ctx: ServiceCtx, linkId: string, secretHash: string): void {
  const ms = useMultisite()
  if (!ms) return
  backfillPreviewLinkSites(ms)
  ms.install.prepare('INSERT OR REPLACE INTO preview_link_sites (secret_hash, site_id, link_id) VALUES (?, ?, ?)').run(secretHash, ctx.siteId, linkId)
}

const backfilled = new WeakSet<Multisite>()

/** Copy every site's existing links into the index, once per install in this process. Safe to repeat. */
export function backfillPreviewLinkSites(ms: Multisite): void {
  if (backfilled.has(ms)) return
  backfilled.add(ms)
  const insert = ms.install.prepare('INSERT OR IGNORE INTO preview_link_sites (secret_hash, site_id, link_id) VALUES (?, ?, ?)')
  for (const site of activeSites(ms.install)) {
    try {
      const rows = ms.pool.withSite(site, (rt) =>
        rt.handle.sqlite.prepare('SELECT id, secret_hash AS secretHash FROM preview_links').all() as LinkRow[],
      )
      for (const row of rows) insert.run(row.secretHash, site.id, row.id)
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', msg: 'preview link index backfill skipped a site', siteId: site.id, error: err instanceof Error ? err.message : String(err) }))
    }
  }
}

type LinkRow = { id: string; secretHash: string }

/**
 * The context of the site a preview-host request's link belongs to. A secret the index does not know uses the
 * request's own site, so an unknown secret gets the same answer as before.
 */
export function previewLinkCtx(fallback: ServiceCtx, rest: string, event?: H3Event): ServiceCtx {
  const ms = useMultisite()
  if (!ms) return fallback
  backfillPreviewLinkSites(ms)
  const secret = rest.split('/')[0] ?? ''
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) return fallback
  const hit = ms.install.prepare('SELECT site_id AS siteId FROM preview_link_sites WHERE secret_hash = ?').get(hashPreviewSecret(secret)) as { siteId: string } | undefined
  if (!hit || hit.siteId === fallback.siteId) return fallback
  const site = activeSites(ms.install).find((s) => s.id === hit.siteId)
  if (!site) return fallback
  return (event ? pinSiteToEvent(event, ms.pool, site) : ms.pool.get(site)).ctx()
}

/** The SHA-256 preview_links stores for a link secret; the index is keyed by the same hash, never the secret. */
export function hashPreviewSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}
