// List company sign-in providers. Operator only. A pinned token cannot read them. Secrets stay hidden.
import { z } from 'zod'
import { listOidcConfig } from '../../oidc/providers'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const listOidcProvidersInput = z.object({}).strict()

export type ListOidcProvidersInput = z.infer<typeof listOidcProvidersInput>

export const listOidcProvidersOp = defineOperation<ListOidcProvidersInput>()({
  name: 'list_oidc_providers',
  effect: 'read',
  demo: 'allow',
  input: listOidcProvidersInput,
  right: { kind: 'ladder', action: 'system.read', target: [{ kind: 'operator_only' }] },
  audit: { action: 'oidc.providers_listed', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return listOidcConfig(ctx)
  },
})
