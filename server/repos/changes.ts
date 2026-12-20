// Change rows. Policy and publish_changes look a change up; they do not decide who may publish it.
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { changes } from '../db/schema'

export type ChangeLookup = typeof changes.$inferSelect

export function findChange(db: Db, siteId: string, id: string): ChangeLookup | undefined {
  return db.select().from(changes).where(and(eq(changes.id, id), eq(changes.siteId, siteId))).get()
}
