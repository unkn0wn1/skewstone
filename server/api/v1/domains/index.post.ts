import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseBody, requireActor } from '../../../utils/api'
import { z } from 'zod'

const schema = z.object({
  change: z.enum(['add', 'confirm', 'fail', 'primary', 'remove']),
  id: z.string().max(80).optional(),
  hostname: z.string().trim().max(253).optional(),
  reason: z.string().max(300).optional(),
})

export default defineApi(async (event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'change_domain', await parseBody(event, schema)),
)
