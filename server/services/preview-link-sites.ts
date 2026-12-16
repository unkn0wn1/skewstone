// Preview links on the preview host (multisite): the address is only /s/<secret>, so the site a link belongs to is
// found through an index in install.db, secret hash to site id. Like domains, which map a hostname to its site there.
// The index only picks the site. Whether the link still works is decided by resolvePreviewLink on that site, so revoked
// and expired links can stay indexed and an undo that revives a link needs no index change.
import Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { activeSites } from './site-pool'
import { v2SitePaths } from './multisite/site-paths'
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
      const rows = site.storageRef === 'legacy'
        ? legacyLinks(ms)
        : fileLinks(v2SitePaths(ms.dataRoot, site.id).db)
      for (const row of rows) insert.run(row.secretHash, site.id, row.id)
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', msg: 'preview link index backfill skipped a site', siteId: site.id, error: err instanceof Error ? err.message : String(err) }))
    }
  }
}

type LinkRow = { id: string; secretHash: string }

function legacyLinks(ms: Multisite): LinkRow[] {
  const legacy = ms.pool.get({ id: ms.legacySiteId, slug: '', storageRef: 'legacy', status: 'active' })
  return legacy.handle.sqlite.prepare('SELECT id, secret_hash AS secretHash FROM preview_links').all() as LinkRow[]
}

function fileLinks(dbFile: string): LinkRow[] {
  if (!existsSync(dbFile)) return []
  const db = new Database(dbFile, { readonly: true, fileMustExist: true })
  try {
    return db.prepare('SELECT id, secret_hash AS secretHash FROM preview_links').all() as LinkRow[]
  } finally {
    db.close()
  }
}

/**
 * The context of the site a preview-host request's link belongs to. Single-site installs, and a secret the index does
 * not know, use the request's own site (site #1), so an unknown secret gets the same answer as before.
 */
export function previewLinkCtx(fallback: ServiceCtx, rest: string): ServiceCtx {
  const ms = useMultisite()
  if (!ms) return fallback
  backfillPreviewLinkSites(ms)
  const secret = rest.split('/')[0] ?? ''
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) return fallback
  const hit = ms.install.prepare('SELECT site_id AS siteId FROM preview_link_sites WHERE secret_hash = ?').get(hashPreviewSecret(secret)) as { siteId: string } | undefined
  if (!hit || hit.siteId === fallback.siteId) return fallback
  const site = activeSites(ms.install).find((s) => s.id === hit.siteId)
  if (!site) return fallback
  return ms.pool.get(site).ctx()
}

/** The SHA-256 preview_links stores for a link secret; the index is keyed by the same hash, never the secret. */
export function hashPreviewSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}
