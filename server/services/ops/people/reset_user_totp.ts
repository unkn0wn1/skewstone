// Clear someone else's two-factor sign-in. Refused for yourself, and for a site admin when the person has another site.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { resetPersonTotp } from '../../people'
import { assertPinCoversPerson, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const resetUserTotpInput = z.object({
  user_id: z.string().trim().min(1).max(80).meta({ description: 'The person id from list_people or list_users.', examples: ['usr_01K'] }),
  reason: reason.optional(),
}).strict()

export type ResetUserTotpInput = z.infer<typeof resetUserTotpInput>

export const resetUserTotpOp = defineOperation<ResetUserTotpInput>()({
  name: 'reset_user_totp',
  effect: 'write',
  demo: { deny: 'Two-factor sign-in is turned off on the public demo.' },
  input: resetUserTotpInput,
  right: { kind: 'ladder', action: 'users.manage', target: [{ kind: 'not_self' }, { kind: 'access_invariants' }] },
  reversibility: { kind: 'none', reason: 'Security: TOTP reset is a credential change.' },
  audit: { action: 'auth.totp_reset', targetType: 'user' },
  execute: (ctx: ServiceCtx, principal: Principal, input: ResetUserTotpInput) => {
    assertPinCoversPerson(ctx, tokenSitePin(ctx, principal), input.user_id)
    resetPersonTotp(ctx, principal.actor, input.user_id)
    return { ok: true as const }
  },
})
