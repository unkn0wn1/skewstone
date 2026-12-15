// What the caller may do, for the controls the builder shows. The same right authorise() reads.
import type { ServiceCtx } from '../context'
import { requireAgentToken, type Principal } from '../agent/principal'
import { definedOperation } from '../ops/registry'
import { allows } from './authorise'

export function capabilities(ctx: ServiceCtx, principal: Principal): { edit_site_part: boolean } {
  const op = definedOperation('edit_site_part')
  if (!op) return { edit_site_part: false }
  if (principal.tokenId) {
    const agent = requireAgentToken(ctx, principal)
    if (agent.token.access !== 'draft') return { edit_site_part: false }
  }
  return { edit_site_part: allows(principal, op) }
}
