import { deleteCookie, getCookie, getQuery, sendRedirect, setCookie } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { clientIp, defineApi, hit, OIDC_TX_COOKIE, OIDC_TX_COOKIE_PATH, SESSION_COOKIE, secureCookies } from '../../../../utils/api'

const ANON = { id: '', role: 'none' as const, isOperator: false }

function missing(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'code' in error && (error as { code: string }).code === 'not_found'
}

function clearBinder(event: Parameters<typeof deleteCookie>[0]): void {
  deleteCookie(event, OIDC_TX_COOKIE, { path: OIDC_TX_COOKIE_PATH })
}

export default defineApi(async (event, ctx) => {
  const ip = clientIp(event) ?? 'unknown'
  const limit = Math.max(1, Number(process.env.SITEBUILDER_LOGIN_LIMIT) || 10)
  if (!hit(`oidc:ip:${ip}`, limit * 2, 15 * 60_000)) {
    clearBinder(event)
    return sendRedirect(event, '/login?oidc=rate_limited', 302)
  }
  const q = getQuery(event)
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
  try {
    const result = await invoke(ctx, guiPrincipal(ANON), 'finish_oidc_sign_in', {
      code: str(q.code),
      state: str(q.state),
      error: str(q.error),
      binder: getCookie(event, OIDC_TX_COOKIE),
    }) as { error?: string; token?: string; expiresAt?: string; next?: string }
    if (result.error || !result.token || !result.expiresAt || !result.next) {
      return sendRedirect(event, `/login?oidc=${result.error ?? 'failed'}`, 302)
    }
    setCookie(event, SESSION_COOKIE, result.token, { httpOnly: true, secure: secureCookies(), sameSite: 'strict', path: '/', expires: new Date(result.expiresAt) })
    return sendRedirect(event, result.next, 302)
  } catch (error) {
    if (missing(error)) throw error
    return sendRedirect(event, '/login?oidc=failed', 302)
  } finally {
    clearBinder(event)
  }
})
