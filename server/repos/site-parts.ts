// Queries for a site-part draft. No rules: the service decides what they mean.
import { and, desc, eq, gt, inArray, isNull, ne } from 'drizzle-orm'
import type { Db } from '../db/client'
import { draftOps, pages, reviews, siteParts, versions } from '../db/schema'

export type SitePartRow = typeof siteParts.$inferSelect

export function findSitePart(db: Db, siteId: string, id: string): SitePartRow | undefined {
  return db.select().from(siteParts).where(and(eq(siteParts.id, id), eq(siteParts.siteId, siteId))).get()
}

export function versionDoc(db: Db, siteId: string, id: string): Record<string, unknown> | undefined {
  return db.select({ doc: versions.doc }).from(versions).where(and(eq(versions.id, id), eq(versions.siteId, siteId))).get()?.doc
}

export function otherActorDraftOp(db: Db, siteId: string, id: string, baseRevision: number, actorKey: string) {
  return db
    .select({ id: draftOps.id })
    .from(draftOps)
    .where(and(eq(draftOps.targetType, 'site_part'), eq(draftOps.targetId, id), eq(draftOps.siteId, siteId), gt(draftOps.revision, baseRevision), ne(draftOps.actorKey, actorKey)))
    .get()
}

export function listMenuKeys(db: Db, siteId: string): string[] {
  return db
    .select({ key: siteParts.key })
    .from(siteParts)
    .where(and(eq(siteParts.siteId, siteId), eq(siteParts.kind, 'menu')))
    .all()
    .map((row) => row.key)
}

export function pagesForLinks(db: Db, siteId: string, ids: string[]) {
  if (!ids.length) return []
  return db
    .select({ id: pages.id, live: pages.publishedVersionId, deletedAt: pages.deletedAt })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), inArray(pages.id, ids)))
    .all()
}

export function pendingReviewId(db: Db, id: string): string | undefined {
  return db
    .select({ id: reviews.id })
    .from(reviews)
    .where(and(eq(reviews.targetType, 'site_part'), eq(reviews.targetId, id), eq(reviews.state, 'pending')))
    .get()?.id
}

export function withdrawReview(db: Db, id: string, decidedAt: string) {
  db.update(reviews).set({ state: 'withdrawn', decidedAt }).where(eq(reviews.id, id)).run()
}

export function insertDraftOp(db: Db, row: typeof draftOps.$inferInsert) {
  db.insert(draftOps).values(row).run()
}

export function updateSitePart(db: Db, id: string, patch: Partial<typeof siteParts.$inferInsert>) {
  db.update(siteParts).set(patch).where(eq(siteParts.id, id)).run()
}

export function latestUndoableDraftOp(db: Db, siteId: string, id: string) {
  return db
    .select()
    .from(draftOps)
    .where(and(eq(draftOps.siteId, siteId), eq(draftOps.targetType, 'site_part'), eq(draftOps.targetId, id), isNull(draftOps.undoneAt), isNull(draftOps.undoOf)))
    .orderBy(desc(draftOps.revision))
    .get()
}

export function markDraftOpUndone(db: Db, id: string, undoneAt: string) {
  db.update(draftOps).set({ undoneAt }).where(eq(draftOps.id, id)).run()
}
