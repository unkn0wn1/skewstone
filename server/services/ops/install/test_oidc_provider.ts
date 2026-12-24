// Run OpenID Connect discovery for a saved provider or an issuer URL. Does not sign anyone in.
import { z } from 'zod'
import { testOidcDiscovery } from '../../oidc/providers'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const testOidcProviderInput = z.object({
  provider_id: z.string().trim().min(1).max(80).optional().meta({ description: 'A saved provider. Leave out to test an issuer URL.' }),
  issuer: z.string().trim().min(1).max(500).optional().meta({ description: 'Issuer URL to test before saving.' }),
}).strict()

export type TestOidcProviderInput = z.infer<typeof testOidcProviderInput>

export const testOidcProviderOp = defineOperation<TestOidcProviderInput>()({
  name: 'test_oidc_provider',
  effect: 'read',
  demo: { deny: 'Company sign-in is turned off on the public demo.' },
  input: testOidcProviderInput,
  right: { kind: 'ladder', action: 'system.read', target: [{ kind: 'operator_only' }] },
  audit: { action: 'oidc.provider_tested', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: TestOidcProviderInput) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return testOidcDiscovery(ctx, { providerId: input.provider_id, issuer: input.issuer })
  },
})
