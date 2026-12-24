// Public list of enabled company sign-in buttons. Display name and id only.
import { z } from 'zod'
import { listOidcLoginProviders } from '../../oidc/public'
import { defineOperation, type ServiceCtx } from '../define'

export const listOidcLoginProvidersInput = z.object({}).strict()

export type ListOidcLoginProvidersInput = z.infer<typeof listOidcLoginProvidersInput>

export const listOidcLoginProvidersOp = defineOperation<ListOidcLoginProvidersInput>()({
  name: 'list_oidc_login_providers',
  effect: 'read',
  demo: 'allow',
  input: listOidcLoginProvidersInput,
  right: { kind: 'public' },
  audit: { action: 'oidc.login_providers_listed', targetType: 'install' },
  execute: (ctx: ServiceCtx) => listOidcLoginProviders(ctx),
})
