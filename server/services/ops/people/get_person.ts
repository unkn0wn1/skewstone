// One person the caller may see. Same rights and site cut as list_people.
import { z } from 'zod'
import { getPersonFor } from '../../people'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const getPersonInput = z.object({
  identity_id: z.string().trim().min(1).max(80).meta({ description: 'The person id from list_people.', examples: ['usr_01K'] }),
}).strict()

export type GetPersonInput = z.infer<typeof getPersonInput>

export const getPersonOp = defineOperation<GetPersonInput>()({
  name: 'get_person',
  effect: 'read',
  demo: 'allow',
  input: getPersonInput,
  right: { kind: 'ladder', action: 'users.manage' },
  audit: { action: 'people.read', targetType: 'user' },
  execute: (ctx: ServiceCtx, principal: Principal, input: GetPersonInput) => getPersonFor(ctx, principal, input.identity_id),
})
