// Job queue and last release for one site file. Queries only.
import { and, desc, eq, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { jobs, releases } from '../db/schema'

export function jobCounts(db: Db, siteId: string): { lane: string; state: string; n: number }[] {
  return db
    .select({ lane: jobs.lane, state: jobs.state, n: sql<number>`count(*)` })
    .from(jobs)
    .where(eq(jobs.siteId, siteId))
    .groupBy(jobs.lane, jobs.state)
    .all()
}

export function oldestQueuedAt(db: Db, siteId: string): string | null {
  return db.select({ runAt: jobs.runAt }).from(jobs).where(and(eq(jobs.siteId, siteId), eq(jobs.state, 'queued'))).orderBy(jobs.runAt).get()?.runAt ?? null
}

export function recentFailedJobs(db: Db, siteId: string): { id: string; kind: string; lastError: string | null; finishedAt: string | null }[] {
  return db
    .select({ id: jobs.id, kind: jobs.kind, lastError: jobs.lastError, finishedAt: jobs.finishedAt })
    .from(jobs)
    .where(and(eq(jobs.siteId, siteId), eq(jobs.state, 'failed')))
    .orderBy(desc(jobs.finishedAt))
    .limit(5)
    .all()
}

export function lastRelease(db: Db, siteId: string): { id: string; kind: string; state: string; createdAt: string; finishedAt: string | null } | null {
  return db
    .select({ id: releases.id, kind: releases.kind, state: releases.state, createdAt: releases.createdAt, finishedAt: releases.finishedAt })
    .from(releases)
    .where(eq(releases.siteId, siteId))
    .orderBy(desc(releases.createdAt))
    .get() ?? null
}
