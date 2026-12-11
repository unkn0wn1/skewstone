import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, parseBody, requireActor } from '../../../../utils/api'
import { z } from 'zod'

const schema = z.object({ note: z.string().trim().max(1000).optional(), overrideReason: z.string().trim().min(5).max(500).optional() })

/** Publish a page. The old /submit path is kept so existing clients still work; it publishes, it does not start a review. */
export default defineApi(async (event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'publish_page', { page_id: param(event, 'id'), ...(await parseBody(event, schema)) }),
)
