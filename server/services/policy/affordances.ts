import type { PageAffordances, PeopleAffordances, TokenAffordances, UserAffordances } from '../../../shared/capabilities'
import { atLeast, can, effectiveRole, ROLES, type Actor, type Role } from '../../../shared/roles'
import type { WorkflowState } from '../../../shared/workflow'

export interface UserAffordanceRow {
  id: string
  role: Role
  isOperator: boolean
  status: string
  totpEnabled: boolean
}

type ActorLike = Pick<Actor, 'id' | 'role' | 'isOperator'>

function managesUsers(actor: ActorLike): boolean {
  return can(actor, 'users.manage')
}

function mayChangeRole(actor: ActorLike, row: UserAffordanceRow): boolean {
  if (!managesUsers(actor) || actor.id === row.id || row.isOperator) return false
  return ROLES.some((role) => role !== row.role && atLeast(effectiveRole(actor), role))
}

// principalOnSite is null once the identity is not active, and reset_user_totp then skips the ceiling.
function ceilingBlocksReset(actor: ActorLike, row: UserAffordanceRow): boolean {
  if (row.status !== 'active') return false
  if (row.isOperator && !actor.isOperator) return true
  return !actor.isOperator && !atLeast(effectiveRole(actor), row.role)
}

function mayResetTotp(actor: ActorLike, row: UserAffordanceRow): boolean {
  return managesUsers(actor) && actor.id !== row.id && row.totpEnabled && !ceilingBlocksReset(actor, row)
}

// updateUser refuses deactivating the last identity that is still an active operator.
function mayDeactivate(actor: ActorLike, row: UserAffordanceRow, activeOperators: number): boolean {
  if (!managesUsers(actor) || actor.id === row.id || row.status !== 'active') return false
  return !(row.isOperator && activeOperators < 2)
}

export function userAffordances(actor: ActorLike, row: UserAffordanceRow & { activeOperators: number }): UserAffordances {
  return {
    changeRole: mayChangeRole(actor, row),
    resetTotp: mayResetTotp(actor, row),
    deactivate: mayDeactivate(actor, row, row.activeOperators),
  }
}

/** activeOperators: active operators across the install, the count updateUser's last-operator guard uses. */
export function withUserAffordances<T extends UserAffordanceRow>(actor: ActorLike, items: readonly T[], activeOperators: number): Array<T & { affordances: UserAffordances }> {
  return items.map((item) => ({ ...item, affordances: userAffordances(actor, { ...item, activeOperators }) }))
}

export function peopleAffordances(actor: ActorLike, row: { id: string; isOperator: boolean; status: string; totpEnabled: boolean }, activeOperators: number, otherSite: boolean): PeopleAffordances {
  const self = actor.id === row.id
  const manage = managesUsers(actor)
  return {
    changeRole: manage && !self && !row.isOperator,
    resetTotp: manage && !self && row.totpEnabled && !ceilingBlocksReset(actor, { ...row, role: 'admin' }) && !otherSite,
    disable: manage && !self && !row.isOperator,
    restore: manage && !self && !row.isOperator,
    setOperator: actor.isOperator && !self,
    deactivateAccount: actor.isOperator && !self && row.status === 'active' && !(row.isOperator && activeOperators < 2),
  }
}

export interface PageAffordancePage {
  workflowState: WorkflowState
  publishedVersionId: string | null
  isSystem: boolean
  createdBy: string
  wasUnpublished: boolean
}

const DELETE_HINT = 'Take it offline first.'

/** binPage with takeOffline, before it looks at child pages and inbound links. */
function mayBin(actor: Actor, page: PageAffordancePage): boolean {
  if (page.isSystem) return false
  const live = page.publishedVersionId !== null
  if (live && !can(actor, 'page.unpublish')) return false
  const ownNeverPublished = page.createdBy === actor.id && !live && !page.wasUnpublished
  return ownNeverPublished || can(actor, 'page.restoreFromBin')
}

/** Mirrors updateAgentToken: your own token, or an operator's token when you can act as them. */
export function tokenAffordances(actor: Pick<Actor, 'id' | 'isOperator'>, token: { ownerUserId: string; ownerIsOperator: boolean }): TokenAffordances {
  return { followOwner: actor.id === token.ownerUserId || (actor.isOperator && token.ownerIsOperator) }
}

export function pageAffordances(actor: Actor, page: PageAffordancePage): PageAffordances {
  const live = page.publishedVersionId !== null
  const publishing = page.workflowState === 'approved'
  const takeOffline = live && !page.isSystem && !publishing && can(actor, 'page.unpublish')
  const mayDelete = mayBin(actor, page) && !publishing
  const canEdit = can(actor, 'page.edit')
  const canUnpublish = can(actor, 'page.unpublish')
  return {
    takeOffline,
    delete: mayDelete && !live,
    deleteHint: mayDelete && live ? DELETE_HINT : null,
    schedulePublish: canEdit && !publishing,
    scheduleUnpublish: takeOffline,
    cancelPublishSchedule: canEdit,
    cancelUnpublishSchedule: canUnpublish,
  }
}
