import { holds, holdsAny } from '#shared/capabilities'
import type { Action } from '#shared/roles'
import { useSession } from './useSession'

export function useCapabilities() {
  const { capabilities } = useSession()
  return {
    can(action: Action): boolean {
      return holds(capabilities.value, action)
    },
    canAny(actions: readonly Action[]): boolean {
      return holdsAny(capabilities.value, actions)
    },
  }
}
