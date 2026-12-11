import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseQuery, requireActor } from '../../../utils/api'
import { z } from 'zod'
import { WORKFLOW_STATES } from '../../../../shared/workflow'

const schema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().max(200).optional(),
  state: z.enum(WORKFLOW_STATES).optional(),
  template: z.string().max(64).optional(),
  parentId: z.string().max(64).optional(),
})

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'list_pages', parseQuery(event, schema)),
)
