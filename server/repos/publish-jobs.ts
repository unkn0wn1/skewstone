// Publish-lane job rows. No rules: the publish service decides which jobs merge.
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { Db } from '../db/client'
import { jobs, releases } from '../db/schema'

export type JobRow = typeof jobs.$inferSelect

export function findJob(db: Db, siteId: string, id: string): JobRow | undefined {
  return db.select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.siteId, siteId))).get()
}

/** People who started a publish that was merged into this lead job. */
export function creatorsMergedInto(db: Db, siteId: string, leadJobId: string): string[] {
  return db
    .select({ createdBy: jobs.createdBy, payload: jobs.payload })
    .from(jobs)
    .where(and(eq(jobs.siteId, siteId), eq(jobs.kind, 'publish')))
    .all()
    .filter((row) => row.payload.mergedInto === leadJobId)
    .map((row) => row.createdBy)
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
}

export function listPublishJobs(db: Db, siteId: string, states: readonly ('queued' | 'running')[]): JobRow[] {
  if (!states.length) return []
  return db
    .select()
    .from(jobs)
    .where(and(eq(jobs.siteId, siteId), eq(jobs.kind, 'publish'), inArray(jobs.state, [...states])))
    .orderBy(asc(jobs.runAt), asc(jobs.id))
    .all()
}

export function setJobPayload(db: Db, id: string, payload: Record<string, unknown>): void {
  db.update(jobs).set({ payload }).where(eq(jobs.id, id)).run()
}

/** Hold absorbed jobs so the worker does not claim them while the lead publish runs. */
export function markJobsMerged(db: Db, ids: string[], leadJobId: string, leaseUntil: string): void {
  if (!ids.length) return
  for (const id of ids) {
    const row = db.select().from(jobs).where(eq(jobs.id, id)).get()
    if (!row) continue
    db.update(jobs)
      .set({ state: 'running', leaseUntil, payload: { ...row.payload, mergedInto: leadJobId } })
      .where(eq(jobs.id, id))
      .run()
  }
}

export function isMergedPayload(payload: Record<string, unknown>): boolean {
  return typeof payload.mergedInto === 'string' && payload.mergedInto.length > 0
}

export function markJobsDone(db: Db, ids: string[], result: Record<string, unknown>, finishedAt: string): void {
  if (!ids.length) return
  db.update(jobs).set({ state: 'done', result, leaseUntil: null, finishedAt }).where(inArray(jobs.id, ids)).run()
}

export function markJobsFailed(db: Db, ids: string[], error: string, finishedAt: string): void {
  if (!ids.length) return
  db.update(jobs).set({ state: 'failed', lastError: error, leaseUntil: null, finishedAt }).where(inArray(jobs.id, ids)).run()
}

/** Milliseconds the last live publish took, or null when none has finished. */
export function lastPublishDurationMs(db: Db, siteId: string): number | null {
  const row = db
    .select({ createdAt: releases.createdAt, finishedAt: releases.finishedAt })
    .from(releases)
    .where(and(eq(releases.siteId, siteId), eq(releases.kind, 'publish'), eq(releases.state, 'live')))
    .orderBy(desc(releases.finishedAt))
    .limit(1)
    .get()
  if (!row?.finishedAt) return null
  const ms = Date.parse(row.finishedAt) - Date.parse(row.createdAt)
  return Number.isFinite(ms) && ms > 0 ? ms : null
}
