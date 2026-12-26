import { ApiError } from '../utils/api'
import { safeNext } from '../utils/safe-next'
import { plainPathTarget } from '../utils/site-switcher'

export default defineNuxtRouteMiddleware(async (to) => {
  // Accepting an invite happens before there is an account to sign in with.
  if (to.path === '/invite') return
  // The glass design preview is a public page (no builder data on it).
  if (to.path === '/showcase') return
  const { user, sites, loaded, load, homePath, defaultWorkspaceMode, noSitesMessage, alias, landing } = useSession()
  if (!loaded.value) {
    try {
      await load()
    } catch (error) {
      // Not a member of the site in the address (multisite): go to the sites you can open.
      if (error instanceof ApiError && error.status === 404 && typeof to.params.site === 'string') return navigateTo('/pages', { external: true })
      if (to.path !== '/login') return navigateTo({ path: '/login', query: { next: to.fullPath } })
      return
    }
  }
  if (to.path === '/login') {
    if (user.value) return navigateTo(safeNext(to.query.next) ?? homePath())
    return
  }
  if (!user.value) return navigateTo({ path: '/login', query: { next: to.fullPath } })
  // Signed in, but on no site yet: say so instead of opening a site.
  if (noSitesMessage.value) {
    if (to.path !== '/no-sites') return navigateTo('/no-sites')
    return
  }
  if (to.path === '/no-sites') return navigateTo(homePath())
  // A plain path is the short address. When that site is not the first one, open it at /s/<slug> so the page matches.
  const target = plainPathTarget(to.fullPath, typeof to.params.site === 'string', sites.value, alias.value, landing.value, defaultWorkspaceMode())
  if (target) return navigateTo(target, { replace: true })
})
