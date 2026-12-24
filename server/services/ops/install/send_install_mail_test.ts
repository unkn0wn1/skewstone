// Send a test through the install mailer, not the door site's mailer.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { sendInstallTestEmail } from '../../install-mail'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const sendInstallMailTestInput = z.object({
  to: z.string().trim().toLowerCase().max(254).optional().meta({ description: 'Where to send it. Default: the operator\'s own address.' }),
  reason,
}).strict()

export type SendInstallMailTestInput = z.infer<typeof sendInstallMailTestInput>

export const sendInstallMailTestOp = defineOperation<SendInstallMailTestInput>()({
  name: 'send_install_mail_test',
  effect: 'write',
  demo: { deny: 'Mail settings are turned off on the public demo.' },
  input: sendInstallMailTestInput,
  right: { kind: 'ladder', action: 'system.read', target: [{ kind: 'operator_only' }] },
  reversibility: { kind: 'none', reason: 'External side effect: sending mail cannot be recalled. This is a credential check, user-level.' },
  audit: { action: 'install.mail_tested', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: SendInstallMailTestInput) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return sendInstallTestEmail(ctx, principal.actor, input.to)
  },
})
