import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseQuery, requireActor } from '../../../utils/api'
import { z } from 'zod'
import { PREVIEW_LINK_SUBJECTS } from '../../../db/schema'

const schema = z.object({ subjectType: z.enum(PREVIEW_LINK_SUBJECTS), subjectId: z.string().min(1).max(80) })

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'list_preview_links', parseQuery(event, schema)),
)
