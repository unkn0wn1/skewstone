// Put a deactivated account back. Tokens paused by the deactivation stay paused.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { reactivateAccount } from '../../people'
import { assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const reactivateAccountInput = z.object({
  identity_id: z.string().trim().min(1).max(80).meta({ description: 'The person id from list_people.', examples: ['usr_01K'] }),
  reason,
}).strict()

export type ReactivateAccountInput = z.infer<typeof reactivateAccountInput>

export const reactivateAccountOp = defineOperation<ReactivateAccountInput>()({
  name: 'reactivate_account',
  effect: 'write',
  demo: { deny: 'User changes are turned off on the public demo.' },
  input: reactivateAccountInput,
  right: { kind: 'ladder', action: 'users.manage', target: [{ kind: 'operator_only' }, { kind: 'access_invariants' }] },
  reversibility: { kind: 'none', reason: 'Access settings are user-level. Tokens stay paused until someone resumes them.' },
  audit: { action: 'user.reactivated', targetType: 'user' },
  execute: (ctx: ServiceCtx, principal: Principal, input: ReactivateAccountInput) => {
    assertUnpinned(tokenSitePin(ctx, principal))
    return { person: reactivateAccount(ctx, principal.actor, input.identity_id) }
  },
})
