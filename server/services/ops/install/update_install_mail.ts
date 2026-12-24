// Change the install mailer. Secrets are write-only. A pinned token cannot change it.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { updateInstallMail } from '../../install-mail'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

const email = z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Use a full email address.').nullable()

export const updateInstallMailInput = z.object({
  from: email.optional().meta({ description: 'Default from address. Null clears it; mail then comes from the connected Google account.' }),
  reply_to: email.optional().meta({ description: 'Default reply-to. Null clears it.' }),
  google_client_id: z.string().trim().max(200).nullable().optional().meta({ description: 'Google OAuth client id. Null clears it.' }),
  google_client_secret: z.string().trim().min(1).max(4000).optional().meta({ description: 'Google OAuth client secret. Write-only. Leave out to keep the saved secret.' }),
  google_workspace_domain: z.string().trim().toLowerCase().max(253).nullable().optional().meta({ description: 'Google Workspace domain. When set, Connect adds hd=<domain> and the callback refuses an account outside it. Null clears it.' }),
  disconnect: z.boolean().optional().meta({ description: 'True to forget the connected Google account.' }),
  reason,
}).strict()

export type UpdateInstallMailInput = z.infer<typeof updateInstallMailInput>

export const updateInstallMailOp = defineOperation<UpdateInstallMailInput>()({
  name: 'update_install_mail',
  effect: 'write',
  demo: { deny: 'Mail settings are turned off on the public demo.' },
  input: updateInstallMailInput,
  right: { kind: 'ladder', action: 'system.read', target: [{ kind: 'operator_only' }] },
  reversibility: { kind: 'none', reason: 'Mail settings are a credential and a user-level switch. Reconnect Google to restore sending.' },
  audit: { action: 'install.mail_updated', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: UpdateInstallMailInput) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return updateInstallMail(ctx, principal.actor, {
      from: input.from,
      replyTo: input.reply_to,
      googleClientId: input.google_client_id,
      googleClientSecret: input.google_client_secret,
      googleWorkspaceDomain: input.google_workspace_domain,
      disconnect: input.disconnect,
    })
  },
})
