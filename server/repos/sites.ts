// A site's name. No rules: the service decides what a missing row means.
import { eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { sites } from '../db/schema'

export function findSiteName(db: Db, siteId: string): { name: string } | undefined {
  return db.select({ name: sites.name }).from(sites).where(eq(sites.id, siteId)).get()
}

export function findSiteSettings(db: Db, siteId: string): unknown {
  return db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, siteId)).get()?.settings ?? {}
}

export function writeSiteSettings(db: Db, siteId: string, settings: Record<string, unknown>): void {
  db.update(sites).set({ settings }).where(eq(sites.id, siteId)).run()
}
