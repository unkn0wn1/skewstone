// Snapshot capture/restore for user role/status and the agents kill switch (ADR 0029).
import { and, eq } from 'drizzle-orm'
import type { Role } from '../../../shared/roles'
import { users } from '../../db/schema'
import { accessOf } from '../people-access'
import { notFound } from '../errors'
import { updateUser } from '../users'
import { agentsPaused, setAgentsPaused } from './tokens'
import type { OperationUndo } from './undo'

type UserSnap = {
  userId: string
  role: Role
  isOperator: boolean
  status: 'active' | 'deactivated' | 'invited'
}

function userIdOf(input: unknown): string {
  const raw = input as { user_id?: string; userId?: string }
  return raw.user_id ?? raw.userId ?? ''
}

/** update_user: undo restores prior role, operator flag and status. */
export const updateUserUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const userId = userIdOf(input)
    const row = ctx.db.select().from(users).where(and(eq(users.id, userId), eq(users.siteId, ctx.siteId))).get()
    if (!row) throw notFound('That user')
    const access = accessOf(ctx, userId)
    if (!access) throw notFound('That user')
    return { userId, role: access.role, isOperator: access.isOperator, status: row.status } satisfies UserSnap
  },
  restore: (ctx, snap, actor) => {
    const s = snap as UserSnap
    const row = ctx.db.select().from(users).where(and(eq(users.id, s.userId), eq(users.siteId, ctx.siteId))).get()
    if (!row) return
    updateUser(ctx, actor, s.userId, {
      role: s.role,
      isOperator: s.isOperator,
      status: s.status === 'invited' ? undefined : s.status,
    })
  },
}

/** set_agents_paused: undo restores the prior kill-switch value. */
export const setAgentsPausedUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx) => ({ paused: agentsPaused(ctx) }),
  restore: (ctx, snap, actor) => {
    const paused = (snap as { paused: boolean }).paused
    setAgentsPaused(ctx, actor, paused)
  },
}
