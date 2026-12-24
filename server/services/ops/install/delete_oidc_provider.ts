// Delete a company sign-in provider and its links. People keep their Skewstone accounts. Disable is the safer switch.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { deleteOidcProvider } from '../../oidc/providers'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const deleteOidcProviderInput = z.object({
  provider_id: z.string().trim().min(1).max(80).meta({ description: 'The provider id from list_oidc_providers.' }),
  reason,
}).strict()

export type DeleteOidcProviderInput = z.infer<typeof deleteOidcProviderInput>

export const deleteOidcProviderOp = defineOperation<DeleteOidcProviderInput>()({
  name: 'delete_oidc_provider',
  effect: 'write',
  demo: { deny: 'Company sign-in is turned off on the public demo.' },
  input: deleteOidcProviderInput,
  right: { kind: 'ladder', action: 'system.write', target: [{ kind: 'operator_only' }] },
  reversibility: { kind: 'none', reason: 'A credential and a user-level switch. Create the provider again to reverse it. People keep their accounts.' },
  audit: { action: 'oidc.provider_deleted', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: DeleteOidcProviderInput) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return deleteOidcProvider(ctx, principal.actor, input.provider_id)
  },
})
