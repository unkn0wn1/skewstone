// Snapshot capture/restore for user role/status, invite_user, and the agents kill switch (ADR 0029).
import { and, eq, isNull } from 'drizzle-orm'
import type { Role } from '../../../shared/roles'
import { authTokens, sessions, users } from '../../db/schema'
import { accessOf } from '../people-access'
import { AppError, notFound } from '../errors'
import { iso, type ServiceCtx } from '../context'
import { updateUser } from '../users'
import { agentsPaused, setAgentsPaused } from './tokens'
import type { OperationUndo } from './undo'

type UserSnap = {
  userId: string
  role: Role
  isOperator: boolean
  status: 'active' | 'deactivated' | 'invited'
}

type InviteUserSnap = {
  userId: string | null
  /** Status right after create: invited, or active when created with active: true. */
  createdStatus: 'invited' | 'active' | null
}

function userIdOf(input: unknown): string {
  const raw = input as { user_id?: string; userId?: string }
  return raw.user_id ?? raw.userId ?? ''
}

/** Mark unused invite links used so accept cannot revive a removed invite. */
function invalidateInviteTokens(ctx: ServiceCtx, userId: string) {
  ctx.db
    .update(authTokens)
    .set({ usedAt: iso(ctx) })
    .where(and(eq(authTokens.siteId, ctx.siteId), eq(authTokens.userId, userId), eq(authTokens.purpose, 'invite'), isNull(authTokens.usedAt)))
    .run()
}

/** Signing in counts as accepting an active:true invite. */
function hasEverSignedIn(ctx: ServiceCtx, userId: string, lastLoginAt: string | null): boolean {
  if (lastLoginAt) return true
  return !!ctx.db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.siteId, ctx.siteId), eq(sessions.userId, userId))).get()
}

function refuseAcceptedInvite(userId: string): never {
  throw new AppError(
    'conflict',
    'Cannot undo this invite: they already accepted. Deactivate them with update_user instead.',
    undefined,
    { conflicts: [userId] },
  )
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

/**
 * invite_user: undo removes access via updateUser(deactivated) and invalidates invite links,
 * only while still unaccepted. After accept (or any sign-in for active:true), refuse —
 * deactivate with update_user instead. The invite email already queued/sent is not recalled.
 */
export const inviteUserUndo: OperationUndo = {
  kind: 'snapshot',
  capture: () => ({ userId: null, createdStatus: null }) satisfies InviteUserSnap,
  after: (_ctx, _input, result) => {
    const user = (result as { user?: { id?: string; status?: string } } | undefined)?.user
    const status = user?.status === 'active' ? ('active' as const) : user?.status === 'invited' ? ('invited' as const) : null
    return { userId: user?.id ?? null, createdStatus: status } satisfies InviteUserSnap
  },
  restore: (ctx, snap, actor) => {
    const s = snap as InviteUserSnap
    if (!s.userId) throw notFound('That user')
    const row = ctx.db.select().from(users).where(and(eq(users.id, s.userId), eq(users.siteId, ctx.siteId))).get()
    if (!row) throw notFound('That user')
    if (row.status === 'deactivated') return
    // Accepted invite, or active:true account that has signed in.
    if (row.status === 'active' && (s.createdStatus === 'invited' || hasEverSignedIn(ctx, s.userId, row.lastLoginAt))) {
      refuseAcceptedInvite(s.userId)
    }
    invalidateInviteTokens(ctx, s.userId)
    updateUser(ctx, actor, s.userId, { status: 'deactivated' })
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
