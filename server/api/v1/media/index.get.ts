import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseQuery, requireActor } from '../../../utils/api'
import { z } from 'zod'

const schema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().max(200).optional(),
  kind: z.enum(['image', 'video', 'document', 'font']).optional(),
  deleted: z.coerce.boolean().optional(),
})

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'list_media', parseQuery(event, schema)),
)
