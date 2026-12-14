import { ApiError } from '../utils/api'

export default defineNuxtRouteMiddleware(async (to) => {
  // Accepting an invite happens before there is an account to sign in with.
  if (to.path === '/invite') return
  // The glass design preview is a public page (no builder data on it).
  if (to.path === '/showcase') return
  const { user, sites, loaded, load, homePath, noSitesMessage } = useSession()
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
    if (user.value) return navigateTo(homePath())
    return
  }
  if (!user.value) return navigateTo({ path: '/login', query: { next: to.fullPath } })
  // Signed in, but on no site yet: say so instead of opening a site.
  if (noSitesMessage.value) {
    if (to.path !== '/no-sites') return navigateTo('/no-sites')
    return
  }
  if (to.path === '/no-sites') return navigateTo(homePath())
  // One login for the install: someone with no role on site #1 who opens a plain path (/pages) is taken to a site they can open.
  if (typeof to.params.site !== 'string' && sites.value.length && !sites.value.some((s) => s.legacy)) return navigateTo(`${homePath().replace(/\/pages$/, '')}${to.fullPath}`, { replace: true })
})
