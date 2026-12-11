import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, parseBody, requireActor } from '../../../../utils/api'
import { z } from 'zod'
import { MAX_BRIEF_PROMPT } from '../../../../../shared/page-brief'

const schema = z.object({ prompt: z.string().trim().min(1).max(MAX_BRIEF_PROMPT) })

export default defineApi(async (event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'start_page_brief', await parseBody(event, schema)),
)
