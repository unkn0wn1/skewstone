// Finish the install mailer Google sign-in. The signed state is the authority; the session cookie may be missing.
import { z } from 'zod'
import { finishInstallGoogleConnect } from '../../install-mail'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const finishInstallMailConnectInput = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
}).strict()

export type FinishInstallMailConnectInput = z.infer<typeof finishInstallMailConnectInput>

export const finishInstallMailConnectOp = defineOperation<FinishInstallMailConnectInput>()({
  name: 'finish_install_mail_connect',
  effect: 'write',
  demo: { deny: 'Mail settings are turned off on the public demo.' },
  input: finishInstallMailConnectInput,
  right: { kind: 'public' },
  reversibility: { kind: 'none', reason: 'Stores a credential from Google OAuth. User-level. Disconnect with update_install_mail.' },
  audit: { action: 'install.mail_connected', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: FinishInstallMailConnectInput) =>
    finishInstallGoogleConnect(ctx, principal.actor.id ? principal.actor : undefined, input),
})
