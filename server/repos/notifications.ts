// Notification rows. The notify service writes them; this reads a recent alert for one token.
import { and, desc, eq, gte } from 'drizzle-orm'
import type { Db } from '../db/client'
import { notifications } from '../db/schema'

export function recentNotificationsOfKind(
  db: Db,
  siteId: string,
  kind: string,
  fromIso: string,
  limit = 20,
) {
  return db
    .select()
    .from(notifications)
    .where(and(eq(notifications.siteId, siteId), eq(notifications.kind, kind), gte(notifications.createdAt, fromIso)))
    .orderBy(desc(notifications.createdAt))
    .limit(limit)
    .all()
}

export function hasNotificationSince(
  db: Db,
  siteId: string,
  kind: string,
  targetId: string,
  fromIso: string,
): boolean {
  return !!db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.siteId, siteId), eq(notifications.kind, kind), eq(notifications.targetId, targetId), gte(notifications.createdAt, fromIso)))
    .get()
}
