// Queries for users. No rules: the service decides what they mean.
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { users } from '../db/schema'

export function findUser(db: Db, id: string) {
  return db.select().from(users).where(eq(users.id, id)).get()
}

export function findUserByEmail(db: Db, siteId: string, email: string) {
  return db.select().from(users).where(and(eq(users.siteId, siteId), eq(users.email, email))).get()
}
