// One company sign-in provider. Operator only. A pinned token cannot read it. The secret stays hidden.
import { z } from 'zod'
import { getOidcProvider } from '../../oidc/providers'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const getOidcProviderInput = z.object({
  provider_id: z.string().trim().min(1).max(80).meta({ description: 'The provider id from list_oidc_providers.', examples: ['oidc_01K'] }),
}).strict()

export type GetOidcProviderInput = z.infer<typeof getOidcProviderInput>

export const getOidcProviderOp = defineOperation<GetOidcProviderInput>()({
  name: 'get_oidc_provider',
  effect: 'read',
  demo: 'allow',
  input: getOidcProviderInput,
  right: { kind: 'ladder', action: 'system.read', target: [{ kind: 'operator_only' }] },
  audit: { action: 'oidc.provider_read', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: GetOidcProviderInput) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return getOidcProvider(ctx, input.provider_id)
  },
})
