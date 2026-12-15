import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseQuery, requireActor } from '../../../utils/api'
import { z } from 'zod'
import { PREVIEW_LINK_SUBJECTS } from '../../../../shared/preview-links'

const schema = z.object({ subject_type: z.enum(PREVIEW_LINK_SUBJECTS), subject_id: z.string().min(1).max(80) })

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'list_preview_links', parseQuery(event, schema)),
)
