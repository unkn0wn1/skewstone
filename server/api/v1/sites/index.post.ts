import { setResponseStatus } from 'h3'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseBody, requireActor } from '../../../utils/api'
import { z } from 'zod'

const schema = z.object({ name: z.string().trim().min(1).max(120), slug: z.string().trim().toLowerCase().max(48).optional() })

export default defineApi(async (event, ctx) => {
  const created = await invoke(ctx, guiPrincipal(requireActor(event)), 'create_site', await parseBody(event, schema))
  setResponseStatus(event, 201)
  return created
})
