// Snapshot rows for schedule undo. The service decides which one to restore.
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { changes } from '../db/schema'

export function snapshotChanges(db: Db, siteId: string, title: string) {
  return db
    .select()
    .from(changes)
    .where(and(eq(changes.siteId, siteId), eq(changes.kind, 'snapshot'), eq(changes.status, 'published'), eq(changes.title, title)))
    .all()
}
