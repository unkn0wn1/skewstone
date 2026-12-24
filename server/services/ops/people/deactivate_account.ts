// Deactivate the whole account. Ends every session and pauses every token they own.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { deactivateAccount } from '../../people'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const deactivateAccountInput = z.object({
  identity_id: z.string().trim().min(1).max(80).meta({ description: 'The person id from list_people.', examples: ['usr_01K'] }),
  reason,
}).strict()

export type DeactivateAccountInput = z.infer<typeof deactivateAccountInput>

export const deactivateAccountOp = defineOperation<DeactivateAccountInput>()({
  name: 'deactivate_account',
  effect: 'write',
  demo: { deny: 'User changes are turned off on the public demo.' },
  input: deactivateAccountInput,
  right: { kind: 'ladder', action: 'users.manage', target: [{ kind: 'operator_only' }, { kind: 'not_self' }, { kind: 'access_invariants' }] },
  reversibility: { kind: 'none', reason: 'Access settings are user-level. Reactivate with reactivate_account. Tokens stay paused.' },
  audit: { action: 'user.deactivated', targetType: 'user' },
  execute: (ctx: ServiceCtx, principal: Principal, input: DeactivateAccountInput) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return { person: deactivateAccount(ctx, principal.actor, input.identity_id) }
  },
})
