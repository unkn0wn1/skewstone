import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseBody, requireActor } from '../../../utils/api'
import { z } from 'zod'

const bodySchema = z
  .object({
    ids: z.array(z.string().min(1).max(64)).max(20).optional(),
    limit: z.number().int().min(1).max(20).optional(),
  })
  .strict()

export default defineApi(async (event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'suggest_media_alt_batch', await parseBody(event, bodySchema)),
)
