import { findSiteName } from '../repos/sites'
import { findUser } from '../repos/users'
import { guiPrincipal } from './agent/principal'
import type { ActingAs, ServiceCtx } from './context'
import { landingSlug } from './multisite/landing'
import { sitesFor } from './multisite/sites'
import { useMultisite } from './multisite/state'
import { accessOf } from './people-access'
import { capabilities } from './policy/capabilities'
import { primaryHostOf } from './site-host'

export function authMe(ctx: ServiceCtx, actor: ActingAs, host: string | null | undefined) {
  const user = findUser(ctx.db, actor.id)!
  const ms = useMultisite()
  const site = findSiteName(ctx.db, ctx.siteId)
  const { isOperator } = actor
  return {
    user: { id: user.id, name: user.name, email: user.email, ...(accessOf(ctx, user.id) ?? { role: 'none' as const, isOperator: false }) },
    // The live link: install.db's primary address on a multisite install (a confirmed custom domain, else the built-in one).
    site: { name: site?.name ?? 'Site', primaryDomain: primaryHostOf(ctx) },
    // Multisite stage 6: the sites this person can switch to (all active sites for a platform operator).
    sites: ms ? sitesFor(ms.install, actor.id, isOperator) : undefined,
    // Where sign-in should start them: this domain's site if they can open it, else their first site.
    landing: ms ? landingSlug(ms.install, actor.id, isOperator, host, ms.rootDomain) : undefined,
    capabilities: capabilities(guiPrincipal(actor)),
  }
}
