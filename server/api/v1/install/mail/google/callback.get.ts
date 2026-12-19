import { getQuery, sendRedirect } from 'h3'
import { guiPrincipal, invoke } from '../../../../../services/agent/operations'
import { defineApi } from '../../../../../utils/api'

// Google redirects the browser here. Session cookies are SameSite=Strict, so they may be
// missing; the signed state carries the operator who started the connect. Always redirect.
export default defineApi(async (event, ctx) => {
  const q = getQuery(event)
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
  const actor = event.context.actor as { id: string; role: 'none' } | undefined
  try {
    await invoke(ctx, guiPrincipal((actor ?? { id: '', role: 'none' }) as Parameters<typeof guiPrincipal>[0]), 'finish_install_mail_connect', {
      code: str(q.code),
      state: str(q.state),
      error: str(q.error),
    })
    return sendRedirect(event, '/global/mail?mail=connected', 302)
  } catch {
    return sendRedirect(event, '/global/mail?mail=error', 302)
  }
})
