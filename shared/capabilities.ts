import type { Action } from './roles'

export type Capabilities = readonly Action[]

export interface PageAffordances {
  takeOffline: boolean
  delete: boolean
  /** Set when Delete is shown and not available yet. */
  deleteHint: string | null
  /** A future publish. Hidden while a publish is already running. */
  schedulePublish: boolean
  /** A future unpublish. Same page rules as Take offline. */
  scheduleUnpublish: boolean
  /** Cancel a pending publish schedule. Stays available while a publish is running. */
  cancelPublishSchedule: boolean
  /** Cancel a pending unpublish schedule. Same right as taking the page offline. */
  cancelUnpublishSchedule: boolean
}

export function holds(caps: Capabilities, action: Action): boolean {
  return caps.includes(action)
}

export function holdsAny(caps: Capabilities, actions: readonly Action[]): boolean {
  return actions.some((action) => holds(caps, action))
}

export interface UserAffordances {
  changeRole: boolean
  resetTotp: boolean
  deactivate: boolean
}

export interface PeopleAffordances {
  changeRole: boolean
  resetTotp: boolean
  disable: boolean
  restore: boolean
  setOperator: boolean
  deactivateAccount: boolean
}

/** followOwner: this person may set the token's site list to null (every site its owner can open). */
export interface TokenAffordances {
  followOwner: boolean
}
