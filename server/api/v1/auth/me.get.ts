import { getRequestHost } from 'h3'
import { authMe } from '../../../services/auth-me'
import { identityOf, identitySession } from '../../../services/multisite/identity-session'
import { defineApi, requireActor } from '../../../utils/api'

export default defineApi((event, ctx) => {
  const host = getRequestHost(event, { xForwardedHost: true })
  const lastSiteId = typeof event.context.sessionLastSiteId === 'string' ? event.context.sessionLastSiteId : null
  // Signed in with no role on this site: say who they are and which sites they can open.
  const who = identityOf(event.context)
  if (who && !event.context.actor) return identitySession(who, host, lastSiteId)
  return authMe(ctx, requireActor(event), host, lastSiteId)
})
