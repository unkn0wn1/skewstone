// Target rules for people operations. Only this folder compares roles or reads the operator flag.
import { atLeast, can, effectiveRole, type Actor, type Role } from '../../../shared/roles'
import {
  countActiveOperators,
  findIdentity,
  findMembership,
  identityName,
  listActiveSiteIds,
  listAdminSiteIds,
} from '../../repos/identities'
import { installDb } from '../../repos/install-link'
import type { Principal } from '../agent/principal'
import type { ServiceCtx } from '../context'
import { AppError, forbidden, notFound } from '../errors'

export const LAST_OPERATOR = 'This is the last operator. Make someone else an operator first.'
export const ROLE_ON_OPERATOR = 'This person is an operator, so they have full access on every site and a site role would be ignored. Clear the operator flag first, then set a role.'
export const NOT_SELF = "You can't change your own access. Ask another admin."
export const ROLE_CEILING = 'You cannot give someone a higher role than your own.'
export const TOUCH_OPERATOR = 'Only an operator can change an operator.'
export const TOTP_OTHER_SITE = 'This person also belongs to a site you do not administer. An operator can reset two-factor sign-in.'

type Input = Record<string, unknown>

export function targetId(input: Input): string | undefined {
  const id = input.identity_id ?? input.user_id ?? input.id
  return typeof id === 'string' ? id : undefined
}

function installOf(ctx: ServiceCtx) {
  return installDb(ctx.db)
}

export function applyNotSelf(principal: Principal, input: Input): void {
  const id = targetId(input)
  if (id && id === principal.actor.id) throw new AppError('invalid_state', NOT_SELF)
}

export function applyRoleCeiling(principal: Principal, input: Input): void {
  const role = input.role
  if (typeof role !== 'string' || role === 'none') return
  if (!atLeast(effectiveRole(principal.actor), role as Role)) throw forbidden(ROLE_CEILING)
}

function refuseLastOperator(ctx: ServiceCtx, id: string, clearing: boolean, deactivating: boolean): void {
  if (!clearing && !deactivating) return
  const person = findIdentity(installOf(ctx), id)
  if (!person?.platformOperator) return
  if (countActiveOperators(installOf(ctx)) < 2) {
    throw new AppError('invalid_state', LAST_OPERATOR, [{ path: clearing ? 'is_operator' : 'status', message: clearing ? 'The last operator cannot be cleared.' : 'The last operator cannot be deactivated.' }])
  }
}

function refuseRoleWhileOperator(ctx: ServiceCtx, input: Input, id: string): void {
  const person = findIdentity(installOf(ctx), id)
  if (!person) return
  const stays = input.is_operator === undefined ? person.platformOperator : input.is_operator === true
  if (!stays || input.role === undefined || input.role === 'none') return
  throw new AppError('invalid_state', ROLE_ON_OPERATOR, [{ path: 'role', message: 'Clear the operator flag first.' }])
}

function refuseOverride(ctx: ServiceCtx, input: Input, id: string): void {
  const siteId = typeof input.site_id === 'string' ? input.site_id : undefined
  if (!siteId) return
  const puttingBack = input.status === 'active' || (input.role !== undefined && input.status !== 'removed')
  if (!puttingBack) return
  const membership = findMembership(installOf(ctx), id, siteId)
  if (!membership || membership.status !== 'removed' || !membership.disabledAt) return
  if (input.override_site_disable === true) return
  const who = (membership.disabledBy && identityName(installOf(ctx), membership.disabledBy)) || 'an admin'
  throw new AppError('invalid_state', `This account was disabled on this site by ${who} on ${membership.disabledAt}. Pass override_site_disable: true to put it back.`)
}

function refuseTotpScope(principal: Principal, ctx: ServiceCtx, id: string): void {
  if (principal.actor.isOperator) return
  const adminSites = new Set(listAdminSiteIds(installOf(ctx), principal.actor.id))
  if (listActiveSiteIds(installOf(ctx), id).some((siteId) => !adminSites.has(siteId))) throw forbidden(TOTP_OTHER_SITE)
}

function refuseTotpCeiling(principal: Principal, ctx: ServiceCtx, id: string): void {
  if (principal.actor.isOperator || id === principal.actor.id) return
  const membership = findMembership(installOf(ctx), id, ctx.siteId)
  if (membership && membership.status === 'active' && !atLeast(effectiveRole(principal.actor), membership.role)) {
    throw forbidden('You cannot reset two-factor sign-in for someone with a higher role than yours.')
  }
}

function refuseTouchOperator(principal: Principal, ctx: ServiceCtx, id: string): void {
  if (principal.actor.isOperator) return
  if (findIdentity(installOf(ctx), id)?.platformOperator) throw forbidden(TOUCH_OPERATOR)
}

function refuseForeignSite(principal: Principal, ctx: ServiceCtx, input: Input): void {
  if (principal.actor.isOperator) return
  const siteId = typeof input.site_id === 'string' ? input.site_id : ctx.siteId
  if (!listAdminSiteIds(installOf(ctx), principal.actor.id).includes(siteId)) {
    throw forbidden('You can only change people on a site you administer.')
  }
}

function updateMembershipRules(principal: Principal, ctx: ServiceCtx, input: Input, id: string): void {
  const self = id === principal.actor.id
  if (self && (input.status === 'removed' || (!principal.actor.isOperator && (input.role !== undefined || input.status !== undefined)))) {
    throw new AppError('invalid_state', NOT_SELF)
  }
  refuseForeignSite(principal, ctx, input)
  refuseTouchOperator(principal, ctx, id)
  refuseRoleWhileOperator(ctx, input, id)
  if (input.is_operator === false) refuseLastOperator(ctx, id, true, false)
  if (input.is_operator !== undefined && !principal.actor.isOperator) throw forbidden('Only an operator can change the operator setting.')
  refuseOverride(ctx, input, id)
}

export function applyAccessInvariants(principal: Principal, opName: string, input: Input, ctx: ServiceCtx | undefined): void {
  if (!ctx) throw new AppError('internal', 'Access rules need the service context.')
  const id = targetId(input)
  if ((opName === 'deactivate_account' || opName === 'reactivate_account') && id && !findIdentity(installOf(ctx), id)) throw notFound('That person')
  if (opName === 'deactivate_account' && id) refuseLastOperator(ctx, id, false, true)
  if (opName === 'update_membership' && id) updateMembershipRules(principal, ctx, input, id)
  if (opName === 'reset_user_totp' && id) {
    refuseTouchOperator(principal, ctx, id)
    refuseTotpScope(principal, ctx, id)
    refuseTotpCeiling(principal, ctx, id)
  }
}

export function callerAdminSites(principal: Principal, ctx: ServiceCtx): string[] | 'all' {
  if (principal.actor.isOperator) return 'all'
  return listAdminSiteIds(installOf(ctx), principal.actor.id)
}

/** Operators look a token up by id. Anyone else stays on the door site. */
export function mayFindAnyToken(actor: Pick<Actor, 'role' | 'isOperator'>): boolean {
  return can(actor, 'system.read')
}

/** Only an operator may name a site other than the door when inviting. */
export function mayInviteOntoNamedSite(actor: Pick<Actor, 'role' | 'isOperator'>): boolean {
  return can(actor, 'operator.manage')
}

/** Operators may be told an invite reused an account, or that it is deactivated. */
export function inviteReplyShowsAccount(actor: Pick<Actor, 'role' | 'isOperator'>): boolean {
  return can(actor, 'operator.manage')
}
