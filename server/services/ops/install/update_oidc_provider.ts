// Change a company sign-in provider. An omitted secret is kept. A pinned token cannot write.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { updateOidcProvider } from '../../oidc/providers'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

const domain = z.string().trim().toLowerCase().min(1).max(253)

export const updateOidcProviderInput = z.object({
  provider_id: z.string().trim().min(1).max(80).meta({ description: 'The provider id from list_oidc_providers.' }),
  display_name: z.string().trim().min(1).max(80).optional().meta({ description: 'The name on the login button.' }),
  issuer: z.string().trim().min(1).max(500).optional().meta({ description: 'The OpenID Connect issuer URL. A change runs discovery again.' }),
  client_id: z.string().trim().min(1).max(200).optional().meta({ description: 'The client id registered at the issuer.' }),
  client_secret: z.string().trim().min(1).max(4000).optional().meta({ description: 'Write-only. Leave out to keep the saved secret.' }),
  scopes: z.string().trim().min(1).max(200).optional().meta({ description: 'Space-separated scopes. Must include openid.' }),
  allowed_domains: z.array(domain).min(1).max(50).optional().meta({ description: 'Email domains this issuer may vouch for. At least one.' }),
  create_accounts: z.boolean().optional().meta({ description: 'Allow this provider to create an account with no sites.' }),
  trust_email: z.boolean().optional().meta({ description: 'Accept an email in an allowed domain when email_verified is missing.' }),
  enabled: z.boolean().optional().meta({ description: 'Whether the provider is offered.' }),
  reason,
}).strict()

export type UpdateOidcProviderInput = z.infer<typeof updateOidcProviderInput>

export const updateOidcProviderOp = defineOperation<UpdateOidcProviderInput>()({
  name: 'update_oidc_provider',
  effect: 'write',
  demo: { deny: 'Company sign-in is turned off on the public demo.' },
  input: updateOidcProviderInput,
  right: { kind: 'ladder', action: 'system.write', target: [{ kind: 'operator_only' }] },
  reversibility: { kind: 'none', reason: 'A credential and a user-level switch. Restore the previous values to reverse it.' },
  audit: { action: 'oidc.provider_updated', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: UpdateOidcProviderInput) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return updateOidcProvider(ctx, principal.actor, input.provider_id, {
      displayName: input.display_name,
      issuer: input.issuer,
      clientId: input.client_id,
      clientSecret: input.client_secret,
      scopes: input.scopes,
      allowedDomains: input.allowed_domains,
      createAccounts: input.create_accounts,
      trustEmail: input.trust_email,
      enabled: input.enabled,
    })
  },
})
