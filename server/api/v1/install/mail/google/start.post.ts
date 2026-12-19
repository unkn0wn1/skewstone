import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../../services/agent/operations'
import { defineApi, requireActor } from '../../../../../utils/api'

export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  return invoke(ctx, guiPrincipal(requireActor(event)), 'start_install_mail_connect', body)
})
