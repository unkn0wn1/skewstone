import type { Action } from './roles'

export type Capabilities = readonly Action[]

export interface PageAffordances {
  takeOffline: boolean
  delete: boolean
  /** Set when Delete is shown and not available yet. */
  deleteHint: string | null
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

/** followOwner: this person may set the token's site list to null (every site its owner can open). */
export interface TokenAffordances {
  followOwner: boolean
}
