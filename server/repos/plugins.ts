// Installed-plugin rows. No rules: the service decides what a row means.
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { plugins } from '../db/schema'

export type PluginRecord = typeof plugins.$inferSelect

export function findPluginByPluginId(db: Db, siteId: string, pluginId: string): PluginRecord | undefined {
  return db.select().from(plugins).where(and(eq(plugins.siteId, siteId), eq(plugins.pluginId, pluginId))).get()
}

/** Enabled packages on one site, in plugin id order. */
export function listEnabledPlugins(db: Db, siteId: string): PluginRecord[] {
  const rows = db.select().from(plugins).where(and(eq(plugins.siteId, siteId), eq(plugins.status, 'enabled'))).all()
  rows.sort((a, b) => (a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0))
  return rows
}
