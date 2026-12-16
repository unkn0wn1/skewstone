import type { Action } from './roles'

export type Capabilities = readonly Action[]

export function holds(caps: Capabilities, action: Action): boolean {
  return caps.includes(action)
}

export function holdsAny(caps: Capabilities, actions: readonly Action[]): boolean {
  return actions.some((action) => holds(caps, action))
}
