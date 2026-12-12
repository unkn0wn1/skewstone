import { readBody, setResponseStatus } from 'h3'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, requireActor } from '../../../utils/api'

export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  const created = await invoke(ctx, guiPrincipal(requireActor(event)), 'create_site', body)
  setResponseStatus(event, 201)
  return created
})
