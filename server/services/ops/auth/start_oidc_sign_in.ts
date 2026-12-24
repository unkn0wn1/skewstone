// Start company OpenID Connect sign-in. Browser only. Creates a single-use transaction.
import { z } from 'zod'
import { startOidcSignIn } from '../../oidc/start'
import { defineOperation, type ServiceCtx } from '../define'

export const startOidcSignInInput = z.object({
  provider: z.string().trim().min(1).max(80),
  next: z.string().max(2000).optional(),
  invite: z.string().trim().min(10).max(200).optional(),
}).strict()

export type StartOidcSignInInput = z.infer<typeof startOidcSignInInput>

export const startOidcSignInOp = defineOperation<StartOidcSignInInput>()({
  name: 'start_oidc_sign_in',
  effect: 'write',
  demo: { deny: 'Company sign-in is turned off on the public demo.' },
  input: startOidcSignInInput,
  right: { kind: 'public' },
  reversibility: { kind: 'none', reason: 'User-level. Starts a browser sign-in. The transaction expires in ten minutes.' },
  audit: { action: 'oidc.sign_in_started', targetType: 'install' },
  execute: (ctx: ServiceCtx, _principal, input: StartOidcSignInInput) => startOidcSignIn(ctx, { providerId: input.provider, next: input.next, invite: input.invite }),
})
