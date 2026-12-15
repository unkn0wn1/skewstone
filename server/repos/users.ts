// The user row by id. No rules: the service decides what it means.
import { eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { users } from '../db/schema'

export function findUser(db: Db, id: string) {
  return db.select().from(users).where(eq(users.id, id)).get()
}
