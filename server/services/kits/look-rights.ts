// Rights for copying a kit look, checked before any draft is written.
import { SITE_KITS } from '../../../shared/kits'
import type { SiteKit } from '../../../shared/kits/schema'
import { capabilities } from '../policy/capabilities'
import { requireAgentToken, type Principal } from '../agent/principal'
import { contentDenialUnscoped } from '../agent/discovery'
import { tokenRules, type SignedInAgent } from '../agent/tokens'
import type { ServiceCtx } from '../context'
import { AppError, forbidden } from '../errors'

export function requireKit(key: string): SiteKit {
  const kit = SITE_KITS[key as keyof typeof SITE_KITS]
  if (!kit) throw new AppError('not_found', `There is no kit called "${key}". list_site_kits has the keys.`)
  return kit
}

export function signedAgent(ctx: ServiceCtx, principal: Principal): SignedInAgent {
  return requireAgentToken(ctx, principal)
}

export function assertKitLookRights(agent: SignedInAgent, principal: Principal): void {
  const rules = tokenRules(agent.token)
  if (contentDenialUnscoped(rules, 'edit_header') || contentDenialUnscoped(rules, 'edit_footer')) throw forbidden('change the header and footer')
  if (!capabilities(principal).includes('template.edit')) throw forbidden('set defaults for new sections')
}
