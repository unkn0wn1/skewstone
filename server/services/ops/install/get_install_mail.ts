// The install mailer config. Operator only. A pinned token cannot read it.
import { z } from 'zod'
import { readInstallMail } from '../../install-mail'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const getInstallMailInput = z.object({}).strict()

export type GetInstallMailInput = z.infer<typeof getInstallMailInput>

export const getInstallMailOp = defineOperation<GetInstallMailInput>()({
  name: 'get_install_mail',
  effect: 'read',
  demo: 'allow',
  input: getInstallMailInput,
  right: { kind: 'ladder', action: 'system.read', target: [{ kind: 'operator_only' }] },
  audit: { action: 'install.mail_read', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return readInstallMail(ctx)
  },
})
