// Domains that must use company sign-in. A pinned token cannot write.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { setOidcRequiredDomains } from '../../oidc/providers'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const setOidcRequiredDomainsInput = z.object({
  domains: z.array(z.string().trim().toLowerCase().min(1).max(253)).max(50).meta({ description: 'Email domains that cannot use a password. Empty clears the list.' }),
  reason,
}).strict()

export type SetOidcRequiredDomainsInput = z.infer<typeof setOidcRequiredDomainsInput>

export const setOidcRequiredDomainsOp = defineOperation<SetOidcRequiredDomainsInput>()({
  name: 'set_oidc_required_domains',
  effect: 'write',
  demo: { deny: 'Company sign-in is turned off on the public demo.' },
  input: setOidcRequiredDomainsInput,
  right: { kind: 'ladder', action: 'system.write', target: [{ kind: 'operator_only' }] },
  reversibility: { kind: 'none', reason: 'A user-level switch. Set the previous domain list to reverse it.' },
  audit: { action: 'oidc.required_domains_set', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: SetOidcRequiredDomainsInput) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return setOidcRequiredDomains(ctx, principal.actor, input.domains)
  },
})
