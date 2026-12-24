// Start the install mailer's Google sign-in. The callback writes install.db, not a site secret.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { startInstallGoogleConnect } from '../../install-mail'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const startInstallMailConnectInput = z.object({ reason }).strict()

export type StartInstallMailConnectInput = z.infer<typeof startInstallMailConnectInput>

export const startInstallMailConnectOp = defineOperation<StartInstallMailConnectInput>()({
  name: 'start_install_mail_connect',
  effect: 'write',
  demo: { deny: 'Mail settings are turned off on the public demo.' },
  input: startInstallMailConnectInput,
  right: { kind: 'ladder', action: 'system.read', target: [{ kind: 'operator_only' }] },
  reversibility: { kind: 'none', reason: 'Starts external OAuth; nothing is stored until a person completes sign-in. Credential, user-level.' },
  audit: { action: 'install.mail_connect_started', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return startInstallGoogleConnect(ctx, principal.actor)
  },
})
