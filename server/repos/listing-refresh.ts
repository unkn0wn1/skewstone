// Rows for the nightly Page list redraw. No rules: the service decides when a job or release is due.
import { and, eq, or } from 'drizzle-orm'
import type { Db } from '../db/client'
import { jobs, releases, type ReleaseManifest } from '../db/schema'

export function hasOpenJob(db: Db, siteId: string, kind: 'publish' | 'page_list_refresh', states: readonly ('queued' | 'running')[]): boolean {
  const stateClause = states.length > 1 ? or(eq(jobs.state, states[0]!), eq(jobs.state, states[1]!)) : eq(jobs.state, states[0]!)
  return !!db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.siteId, siteId), eq(jobs.kind, kind), stateClause))
    .get()
}

export function insertBuildingRelease(db: Db, row: { id: string; siteId: string; manifest: ReleaseManifest; createdBy: string; createdAt: string }): void {
  db.insert(releases).values({ ...row, kind: 'publish', state: 'building' }).run()
}

export function markReleaseLive(db: Db, previousId: string, releaseId: string, finishedAt: string): void {
  db.update(releases).set({ state: 'superseded' }).where(eq(releases.id, previousId)).run()
  db.update(releases).set({ state: 'live', finishedAt }).where(eq(releases.id, releaseId)).run()
}
