// People across the sites the caller may see. A site admin is cut to sites they administer. A token is cut to its pin.
import { z } from 'zod'
import { listPeopleFor } from '../../people'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const listPeopleInput = z.object({
  site_id: z.string().trim().min(1).max(80).optional().meta({ description: 'Limit the list to one site. Leave out for every site the caller may see.' }),
}).strict()

export type ListPeopleInput = z.infer<typeof listPeopleInput>

export const listPeopleOp = defineOperation<ListPeopleInput>()({
  name: 'list_people',
  effect: 'read',
  demo: 'allow',
  input: listPeopleInput,
  right: { kind: 'ladder', action: 'users.manage' },
  audit: { action: 'people.listed', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: ListPeopleInput) => listPeopleFor(ctx, principal, input.site_id),
})
