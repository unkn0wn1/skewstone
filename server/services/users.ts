// Inviting and changing users. The operator flag (ADR 0007) is god mode, so only an existing operator may set
// or clear it (shared/roles.ts).
import { and, eq } from 'drizzle-orm'
import { atLeast, can, effectiveRole, NO_CONTENT_ROLE, type Role } from '../../shared/roles'
import { users } from '../db/schema'
import { accessOf, writeAccess } from './people-access'
import { audit } from './audit'
import { createAuthToken, createUser, revokeAllSessions } from './auth'
import type { ActingAs, ServiceCtx } from './context'
import { AppError, forbidden, notFound } from './errors'
import { installOf } from './install-db'
import { notifyUsersChanged } from './multisite/principal'
import { updateMembership } from './multisite/sites'
import { useMultisite } from './multisite/state'

export interface UserPatch {
  role?: Role
  isOperator?: boolean
  status?: 'active' | 'deactivated'
}

/** Only an operator may hand out operator rights. An AI session or an agent token acting for an operator is that operator (no AI-specific gate). */
function canGrantOperator(actor: ActingAs): boolean {
  return can(actor, 'operator.manage')
}

function checkOperatorOnly(role: Role, isOperator: boolean) {
  if (role === NO_CONTENT_ROLE && !isOperator) {
    throw new AppError('validation_failed', 'An account with no content role has to be an operator.', [{ path: 'role', message: 'Only valid for an operator.' }])
  }
}

/**
 * An operator has full access on every site whatever role is stored on them, so a site role set on an operator would be
 * ignored without a word. Refuse it. Clear the operator flag first (in this request or an earlier one), then set a role.
 * 'none' stays allowed: it is the operator's own "no site role" state.
 */
function refuseRoleOnOperator(current: { role: Role; isOperator: boolean }, patch: UserPatch) {
  const staysOperator = patch.isOperator ?? current.isOperator
  if (!staysOperator || patch.role === undefined || patch.role === NO_CONTENT_ROLE || patch.role === current.role) return
  throw new AppError('invalid_state', 'This person is an operator, so they have full access on every site and a site role would be ignored. Clear the operator flag first, then set a role.', [
    { path: 'role', message: 'Clear the operator flag first.' },
  ])
}

/** The install always keeps one active operator: clearing the flag from the last one, or deactivating them, would leave nobody able to manage operators. */
function refuseLastOperatorCleared(ctx: ServiceCtx, id: string, current: { isOperator: boolean }, patch: UserPatch) {
  const clearsFlag = patch.isOperator === false
  const deactivates = patch.status === 'deactivated'
  if ((!clearsFlag && !deactivates) || !current.isOperator) return
  const others = installOf(ctx).prepare("SELECT COUNT(*) AS n FROM identities WHERE platform_operator = 1 AND status = 'active' AND id <> ?").get(id) as { n: number }
  if (others.n === 0) throw new AppError('invalid_state', 'This is the last operator. Make someone else an operator first.', [{ path: clearsFlag ? 'isOperator' : 'status', message: clearsFlag ? 'The last operator cannot be cleared.' : 'The last operator cannot be deactivated.' }])
}

export function inviteUser(ctx: ServiceCtx, actor: ActingAs, input: { email: string; name: string; role: Role; isOperator?: boolean; active?: boolean }) {
  const isOperator = input.isOperator ?? false
  if ((isOperator || input.role === NO_CONTENT_ROLE) && !canGrantOperator(actor)) throw forbidden('Only an operator can make someone an operator.')
  checkOperatorOnly(input.role, isOperator)
  // An operator has full access on every site, so a site role stored on them would be ignored. Invite them with no site role.
  if (isOperator && input.role !== NO_CONTENT_ROLE) {
    throw new AppError('validation_failed', 'An operator has full access on every site, so a site role on them would be ignored. Invite them with the role none.', [{ path: 'role', message: 'Use none for an operator.' }])
  }
  // Reuse a deactivated row for the same email (invite undo deactivates rather than deletes).
  const email = input.email.trim().toLowerCase()
  const prior = ctx.db.select().from(users).where(and(eq(users.siteId, ctx.siteId), eq(users.email, email))).get()
  if (prior?.status === 'deactivated') {
    const status = input.active ? ('active' as const) : ('invited' as const)
    ctx.db
      .update(users)
      .set({ name: input.name.trim(), status, passwordHash: null, totp: null, lastLoginAt: null })
      .where(eq(users.id, prior.id))
      .run()
    installOf(ctx).prepare('UPDATE identities SET name = ?, status = ?, password_hash = NULL, totp = NULL, last_login_at = NULL WHERE id = ?').run(input.name.trim(), status, prior.id)
    writeAccess(ctx, prior.id, { role: input.role, isOperator, status })
    const inviteToken = input.active ? undefined : createAuthToken(ctx, prior.id, 'invite', 7 * 24 * 60 * 60_000)
    const user = { ...prior, name: input.name.trim(), status, passwordHash: null, totp: null, lastLoginAt: null, role: input.role, isOperator }
    audit(ctx, actor, input.active ? 'user.created' : 'user.invited', { type: 'user', id: user.id }, { role: user.role, isOperator: user.isOperator, status: user.status, reused: true })
    if (isOperator) audit(ctx, actor, 'user.operator_granted', { type: 'user', id: user.id }, { via: 'invite' })
    notifyUsersChanged(ctx)
    return { user, inviteToken }
  }
  const created = createUser(ctx, { ...input, isOperator })
  audit(ctx, actor, input.active ? 'user.created' : 'user.invited', { type: 'user', id: created.user.id }, { role: created.user.role, isOperator: created.user.isOperator, status: created.user.status })
  if (isOperator) audit(ctx, actor, 'user.operator_granted', { type: 'user', id: created.user.id }, { via: 'invite' })
  notifyUsersChanged(ctx)
  return created
}

export function updateUser(ctx: ServiceCtx, actor: ActingAs, id: string, patch: UserPatch): void {
  // One check for every caller. The builder, REST and MCP all reach this function; a door must not keep its own copy.
  if (!can(actor, 'users.manage')) throw forbidden('You may not manage users.')
  const user = ctx.db.select().from(users).where(and(eq(users.id, id), eq(users.siteId, ctx.siteId))).get()
  if (!user) throw notFound('That user')
  const current = accessOf(ctx, id) ?? { role: 'none' as const, isOperator: false }
  // The same ceiling as minting a token: the resulting role cannot sit above the caller's own level. An operator counts as an admin.
  if (patch.role && patch.role !== NO_CONTENT_ROLE && !atLeast(effectiveRole(actor), patch.role)) {
    throw forbidden('You cannot give someone a higher role than your own.')
  }
  const changesOperator = patch.isOperator !== undefined && patch.isOperator !== current.isOperator
  const makesNone = patch.role === NO_CONTENT_ROLE && current.role !== NO_CONTENT_ROLE
  if ((changesOperator || makesNone) && !canGrantOperator(actor)) throw forbidden('Only an operator can change the operator setting.')
  // An operator keeps full access whatever their own role, so only the role of a plain admin is guarded.
  if (id === actor.id && ((!actor.isOperator && patch.role && patch.role !== 'admin') || patch.status === 'deactivated')) {
    throw new AppError('invalid_state', "You can't remove your own admin access. Ask another admin.")
  }
  // An operator with no stored role who stops being an operator needs a role in the same call; clearing the flag alone is refused.
  if (patch.isOperator === false && current.isOperator && current.role === NO_CONTENT_ROLE && (patch.role === undefined || patch.role === NO_CONTENT_ROLE)) {
    throw new AppError('invalid_state', 'This person has no content role. Pass a role (publisher, designer or admin) when you clear the operator flag.', [{ path: 'role', message: 'Pass a role when you clear the operator flag.' }])
  }
  checkOperatorOnly(patch.role ?? current.role, patch.isOperator ?? current.isOperator)
  refuseRoleOnOperator(current, patch)
  refuseLastOperatorCleared(ctx, id, current, patch)
  // Multisite: on any site but #1, a membership change goes through updateMembership (the site row only mirrors status).
  const ms = useMultisite()
  if (ms && ctx.siteId !== ms.legacySiteId) {
    if (changesOperator) throw new AppError('invalid_state', 'Operators are set on site #1.')
    if (patch.role === NO_CONTENT_ROLE) throw new AppError('validation_failed', 'Pick a site role.', [{ path: 'role', message: 'Pick a site role.' }])
    updateMembership(ms.install, ctx.siteId, id, { role: patch.role as Exclude<Role, 'none'> | undefined, status: patch.status }, ctx.now())
  }
  // ADR 0036: clearing the operator flag, or setting status back to active, does not resume a paused token.
  if (patch.status) ctx.db.update(users).set({ status: patch.status }).where(eq(users.id, id)).run()
  if (!(ms && ctx.siteId !== ms.legacySiteId)) writeAccess(ctx, id, patch)
  // On another site, deactivating removes this site's access only, so the person stays signed in to their other sites.
  if (patch.status === 'deactivated' && !(ms && ctx.siteId !== ms.legacySiteId)) revokeAllSessions(ctx, id)
  // Clearing the operator flag together with a role is one change, so it is one audit row, holding both before and after.
  if (changesOperator && patch.isOperator === false && patch.role !== undefined) {
    audit(ctx, actor, 'user.operator_cleared', { type: 'user', id }, {
      via: 'update',
      before: { isOperator: current.isOperator, role: current.role },
      after: { isOperator: false, role: patch.role },
    })
  } else {
    audit(ctx, actor, 'user.updated', { type: 'user', id }, patch as Record<string, unknown>)
    if (changesOperator) audit(ctx, actor, patch.isOperator ? 'user.operator_granted' : 'user.operator_cleared', { type: 'user', id }, { via: 'update' })
  }
  notifyUsersChanged(ctx)
}
