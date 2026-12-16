// A fingerprint of the tables a read must leave unchanged. Menus are site parts.
// Settings live on the site row. Page revisions are the versions table; draft ops are the edit log.
import { createHash } from 'node:crypto'
import { brandPacks, changes, draftOps, media, mediaCrops, pages, siteParts, sites, versions } from '../../server/db/schema'
import type { ServiceCtx } from '../../server/services/context'

function hashRows(rows: readonly unknown[]): { count: number; hash: string } {
  const sorted = rows.map((row) => JSON.stringify(row)).sort()
  return { count: rows.length, hash: createHash('sha256').update(sorted.join('\n')).digest('hex') }
}

export function siteContentFingerprint(ctx: ServiceCtx) {
  const db = ctx.db
  return {
    pages: hashRows(db.select().from(pages).all()),
    pageRevisions: hashRows(db.select().from(versions).all()),
    draftOps: hashRows(db.select().from(draftOps).all()),
    siteParts: hashRows(db.select().from(siteParts).all()),
    media: hashRows(db.select().from(media).all()),
    mediaCrops: hashRows(db.select().from(mediaCrops).all()),
    brand: hashRows(db.select().from(brandPacks).all()),
    settings: hashRows(db.select({ id: sites.id, settings: sites.settings }).from(sites).all()),
    changes: hashRows(db.select().from(changes).all()),
  }
}
