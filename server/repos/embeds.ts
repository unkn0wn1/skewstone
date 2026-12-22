// Queries for registered embeds. No rules: the service decides what a missing row means.
import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../db/client'
import { embeds } from '../db/schema'

export type EmbedRow = typeof embeds.$inferSelect

export function findLiveEmbed(db: Db, siteId: string, id: string): EmbedRow | undefined {
  return db.select().from(embeds).where(and(eq(embeds.id, id), eq(embeds.siteId, siteId), isNull(embeds.archivedAt))).get()
}

export function writeEmbedConfig(db: Db, id: string, config: Record<string, unknown>): void {
  db.update(embeds).set({ config }).where(eq(embeds.id, id)).run()
}
