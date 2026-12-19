// Schedule rows. No rules: the service decides what a missing row means.
import { and, count, desc, eq, ne } from 'drizzle-orm'
import type { Db } from '../db/client'
import { pages, schedules } from '../db/schema'

export type ScheduleRow = typeof schedules.$inferSelect

export type SchedulePage = {
  id: string
  deletedAt: string | null
  workflowState: string
  publishedVersionId: string | null
  draftVersionId: string | null
  draftRevision: number
  isSystem: boolean
  path: string
  publishedPath: string | null
  slug: string
  parentId: string | null
}

export function findSchedulePage(db: Db, siteId: string, pageId: string): SchedulePage | undefined {
  return db
    .select({
      id: pages.id,
      deletedAt: pages.deletedAt,
      workflowState: pages.workflowState,
      publishedVersionId: pages.publishedVersionId,
      draftVersionId: pages.draftVersionId,
      draftRevision: pages.draftRevision,
      isSystem: pages.isSystem,
      path: pages.path,
      publishedPath: pages.publishedPath,
      slug: pages.slug,
      parentId: pages.parentId,
    })
    .from(pages)
    .where(and(eq(pages.id, pageId), eq(pages.siteId, siteId)))
    .get()
}

export function findSchedule(db: Db, siteId: string, id: string): ScheduleRow | undefined {
  return db.select().from(schedules).where(and(eq(schedules.id, id), eq(schedules.siteId, siteId))).get()
}

export function findPendingSchedule(db: Db, siteId: string, pageId: string, kind: string): ScheduleRow | undefined {
  return db
    .select()
    .from(schedules)
    .where(and(eq(schedules.siteId, siteId), eq(schedules.pageId, pageId), eq(schedules.kind, kind), eq(schedules.status, 'scheduled')))
    .get()
}

export function countPendingSchedules(db: Db, siteId: string): number {
  return db
    .select({ n: count() })
    .from(schedules)
    .where(and(eq(schedules.siteId, siteId), eq(schedules.status, 'scheduled'), ne(schedules.kind, 'rebuild_listings')))
    .get()?.n ?? 0
}

/** One site-wide nightly row. A unique index does not collapse these: `page_id` is null, and SQLite treats nulls as distinct. */
export function findPendingListingRebuild(db: Db, siteId: string): ScheduleRow | undefined {
  return db
    .select()
    .from(schedules)
    .where(and(eq(schedules.siteId, siteId), eq(schedules.kind, 'rebuild_listings'), eq(schedules.status, 'scheduled')))
    .get()
}

export function listSchedulesForPage(db: Db, siteId: string, pageId: string): ScheduleRow[] {
  return db
    .select()
    .from(schedules)
    .where(and(eq(schedules.siteId, siteId), eq(schedules.pageId, pageId), ne(schedules.status, 'replaced')))
    .orderBy(desc(schedules.createdAt))
    .limit(20)
    .all()
}

export function pendingSchedulesForPage(db: Db, siteId: string, pageId: string): ScheduleRow[] {
  return db.select().from(schedules).where(and(eq(schedules.siteId, siteId), eq(schedules.pageId, pageId), eq(schedules.status, 'scheduled'))).all()
}

export function pendingSchedulesForToken(db: Db, siteId: string, tokenId: string): ScheduleRow[] {
  return db.select().from(schedules).where(and(eq(schedules.siteId, siteId), eq(schedules.tokenId, tokenId), eq(schedules.status, 'scheduled'))).all()
}

export function insertSchedule(db: Db, row: ScheduleRow): void {
  db.insert(schedules).values(row).run()
}

export function updateSchedule(db: Db, siteId: string, id: string, patch: Partial<Omit<ScheduleRow, 'id' | 'siteId'>>): void {
  db.update(schedules).set(patch).where(and(eq(schedules.id, id), eq(schedules.siteId, siteId))).run()
}
