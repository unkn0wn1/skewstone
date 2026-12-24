// Finish company OpenID Connect sign-in. The binder cookie ties the callback to the browser that started it.
import { z } from 'zod'
import { finishOidcSignIn } from '../../oidc/callback'
import { defineOperation, type ServiceCtx } from '../define'

export const finishOidcSignInInput = z.object({
  code: z.string().max(4000).optional(),
  state: z.string().max(400).optional(),
  error: z.string().max(200).optional(),
  binder: z.string().max(400).optional(),
}).strict()

export type FinishOidcSignInInput = z.infer<typeof finishOidcSignInInput>

export const finishOidcSignInOp = defineOperation<FinishOidcSignInInput>()({
  name: 'finish_oidc_sign_in',
  effect: 'write',
  demo: { deny: 'Company sign-in is turned off on the public demo.' },
  input: finishOidcSignInInput,
  right: { kind: 'public' },
  reversibility: { kind: 'none', reason: 'User-level. Opens a builder session from a checked ID token. Sign out ends it.' },
  audit: { action: 'auth.login', targetType: 'install' },
  execute: (ctx: ServiceCtx, _principal, input: FinishOidcSignInInput) => finishOidcSignIn(ctx, input),
})
