import { eq } from 'drizzle-orm'
import { sites } from '../db/schema'
import type { Db } from '../db/client'
import { readSettings } from '../../shared/settings'

export function appConnectionsOpen(db: Db, siteId: string): boolean {
  const raw = db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, siteId)).get()?.settings
  return readSettings(raw).agent.appConnections
}

export function writeAppConnections(db: Db, siteId: string, enabled: boolean): void {
  const row = db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, siteId)).get()
  const current = readSettings(row?.settings)
  db.update(sites)
    .set({ settings: { ...(row?.settings ?? {}), agent: { ...current.agent, appConnections: enabled } } })
    .where(eq(sites.id, siteId))
    .run()
}
