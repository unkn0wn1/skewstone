import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseBody, requireActor } from '../../../utils/api'
import { z } from 'zod'

const schema = z.object({
  kind: z.enum(['header', 'footer', 'menu', 'banner']),
  label: z.string().trim().min(1).max(60).optional(),
})

export default defineApi(async (event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'add_site_part', await parseBody(event, schema)),
)
