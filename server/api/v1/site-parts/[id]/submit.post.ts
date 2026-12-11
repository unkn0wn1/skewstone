import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, parseBody, requireActor } from '../../../../utils/api'
import { z } from 'zod'

export default defineApi(async (event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'publish_site_part', {
    site_part_id: param(event, 'id'),
    ...(await parseBody(event, z.object({ note: z.string().trim().max(1000).optional() }))),
  }),
)
