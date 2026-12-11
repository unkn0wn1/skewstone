import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseBody, requireActor } from '../../../utils/api'
import { z } from 'zod'

const schema = z.object({ title: z.string().trim().min(1).max(120), template: z.string().min(1).max(64), parentId: z.string().max(64).nullish(), slug: z.string().max(80).optional() })

export default defineApi(async (event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'create_page', await parseBody(event, schema)),
)
