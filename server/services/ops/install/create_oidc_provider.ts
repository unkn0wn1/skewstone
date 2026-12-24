// Add a company sign-in provider. Runs discovery. The client secret is write-only.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { createOidcProvider } from '../../oidc/providers'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

const domain = z.string().trim().toLowerCase().min(1).max(253)

export const createOidcProviderInput = z.object({
  display_name: z.string().trim().min(1).max(80).meta({ description: 'The name on the login button.' }),
  issuer: z.string().trim().min(1).max(500).meta({ description: 'The OpenID Connect issuer URL.' }),
  client_id: z.string().trim().min(1).max(200).meta({ description: 'The client id registered at the issuer.' }),
  client_secret: z.string().trim().min(1).max(4000).meta({ description: 'The client secret. Write-only. Never returned.' }),
  scopes: z.string().trim().min(1).max(200).optional().meta({ description: 'Space-separated scopes. Default: openid email profile.' }),
  allowed_domains: z.array(domain).min(1).max(50).meta({ description: 'Email domains this issuer may vouch for. At least one.' }),
  create_accounts: z.boolean().optional().meta({ description: 'Allow this provider to create an account with no sites. Default off.' }),
  trust_email: z.boolean().optional().meta({ description: 'Accept an email in an allowed domain when email_verified is missing. Default off.' }),
  enabled: z.boolean().optional().meta({ description: 'Whether the provider is offered. Default on.' }),
  reason,
}).strict()

export type CreateOidcProviderInput = z.infer<typeof createOidcProviderInput>

export const createOidcProviderOp = defineOperation<CreateOidcProviderInput>()({
  name: 'create_oidc_provider',
  effect: 'write',
  demo: { deny: 'Company sign-in is turned off on the public demo.' },
  input: createOidcProviderInput,
  right: { kind: 'ladder', action: 'system.write', target: [{ kind: 'operator_only' }] },
  reversibility: { kind: 'none', reason: 'A credential and a user-level switch. Delete or disable the provider to reverse it.' },
  audit: { action: 'oidc.provider_created', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: CreateOidcProviderInput) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return createOidcProvider(ctx, principal.actor, {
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
