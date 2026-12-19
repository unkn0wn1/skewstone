import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('global routing', () => {
  it('keeps /global off the site copies and the plain-path rewrite', () => {
    const nuxt = readFileSync('nuxt.config.ts', 'utf8')
    expect(nuxt).toContain("page.path === '/global'")
    expect(nuxt).toContain("'/global': { ssr: false }")
    expect(readFileSync('app/utils/site-switcher.ts', 'utf8')).toContain("path === '/global'")
    expect(readFileSync('app/utils/site-scope.ts', 'utf8')).toContain('install\\/')
  })

  it('sends a signed-in person with no sites to /no-sites, including from /global', () => {
    const src = readFileSync('app/middleware/auth.global.ts', 'utf8')
    expect(src).toContain('if (noSitesMessage.value)')
    expect(src).toContain("if (to.path !== '/no-sites') return navigateTo('/no-sites')")
    expect(src).not.toContain('/global')
  })

  it('redirects the old Settings addresses to Global', () => {
    expect(readFileSync('app/pages/settings/sites.vue', 'utf8')).toContain("navigateTo('/global/sites'")
    expect(readFileSync('app/pages/settings/system.vue', 'utf8')).toContain("navigateTo('/global/system'")
    expect(readFileSync('app/pages/settings/backups.vue', 'utf8')).toContain("navigateTo('/global/backups'")
  })
})
