// Add a person to a site, change the level, disable, put back, or set the operator flag.
import { z } from 'zod'
import { ROLES_WITH_NONE } from '../../../../shared/roles'
import { reason } from '../../agent/schemas'
import { changeMembership } from '../../people'
import { assertSiteInPin, assertUnpinned, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const updateMembershipInput = z.object({
  identity_id: z.string().trim().min(1).max(80).meta({ description: 'The person id from list_people.', examples: ['usr_01K'] }),
  site_id: z.string().trim().min(1).max(80).meta({ description: 'The site id from list_install_sites or list_people.', examples: ['site_01K'] }),
  role: z.enum(ROLES_WITH_NONE).optional().meta({ description: 'publisher, designer, admin, or none. A site role is refused while the operator flag is on.' }),
  status: z.enum(['active', 'removed']).optional().meta({ description: 'removed disables them on this site only. active puts a membership back.' }),
  is_operator: z.boolean().optional().meta({ description: 'The operator flag. Only an operator may set or clear it. A pinned token cannot.' }),
  override_site_disable: z.boolean().optional().meta({ description: 'Required to put back a membership an admin disabled. Does not reactivate a deactivated account.' }),
  reason,
}).strict()

export type UpdateMembershipInput = z.infer<typeof updateMembershipInput>

export const updateMembershipOp = defineOperation<UpdateMembershipInput>()({
  name: 'update_membership',
  effect: 'write',
  demo: { deny: 'User changes are turned off on the public demo.' },
  input: updateMembershipInput,
  right: {
    kind: 'ladder',
    action: 'users.manage',
    target: [{ kind: 'role_ceiling', max: 'admin' }, { kind: 'access_invariants' }],
  },
  reversibility: { kind: 'none', reason: 'Access settings are user-level. They are audited, not undone.' },
  audit: { action: 'membership.updated', targetType: 'user' },
  execute: (ctx: ServiceCtx, principal: Principal, input: UpdateMembershipInput) => {
    const pin = tokenSitePin(ctx, principal)
    if (input.is_operator !== undefined) assertUnpinned(pin)
    assertSiteInPin(pin, input.site_id)
    return { person: changeMembership(ctx, principal.actor, input) }
  },
})
