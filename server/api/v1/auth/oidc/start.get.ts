import { getQuery, sendRedirect } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { clientIp, defineApi, hit } from '../../../../utils/api'

const ANON = { id: '', role: 'none' as const, isOperator: false }

function missing(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'code' in error && (error as { code: string }).code === 'not_found'
}

export default defineApi(async (event, ctx) => {
  const ip = clientIp(event) ?? 'unknown'
  const limit = Math.max(1, Number(process.env.SITEBUILDER_LOGIN_LIMIT) || 10)
  if (!hit(`oidc:ip:${ip}`, limit * 2, 15 * 60_000)) {
    return sendRedirect(event, '/login?oidc=rate_limited', 302)
  }
  const q = getQuery(event)
  const provider = typeof q.provider === 'string' ? q.provider : ''
  const next = typeof q.next === 'string' ? q.next : undefined
  try {
    const started = await invoke(ctx, guiPrincipal(ANON), 'start_oidc_sign_in', { provider, next }) as { url: string }
    return sendRedirect(event, started.url, 302)
  } catch (error) {
    if (missing(error)) throw error
    return sendRedirect(event, '/login?oidc=failed', 302)
  }
})
