// Every token on the install. Operator only. A pinned token sees the cut in the table.
import { z } from 'zod'
import { listTokensAcrossSites } from '../../install-tokens'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const listAllTokensInput = z.object({}).strict()

export type ListAllTokensInput = z.infer<typeof listAllTokensInput>

export const listAllTokensOp = defineOperation<ListAllTokensInput>()({
  name: 'list_all_tokens',
  effect: 'read',
  demo: 'allow',
  input: listAllTokensInput,
  right: { kind: 'ladder', action: 'settings.manage', target: [{ kind: 'operator_only' }] },
  audit: { action: 'tokens.listed_all', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal) => listTokensAcrossSites(ctx, principal),
})
