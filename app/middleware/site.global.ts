// Multisite stage 6: once the builder is showing another site (/s/<slug>/…), keep plain links (/pages, /media …) on
// that site. Leaving a site is a full load from the site switcher, so this never traps anyone.
import { stayOnSiteTarget } from '../utils/site-switcher'

export default defineNuxtRouteMiddleware((to, from) => {
  const site = typeof from.params.site === 'string' ? from.params.site : null
  const target = stayOnSiteTarget(site, typeof to.params.site === 'string', to.fullPath)
  if (target) return navigateTo(target, { replace: true })
})
