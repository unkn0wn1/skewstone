// Create-site screen: operator-only Settings area, slug suggestion matching the server.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { holds } from '../shared/capabilities'
import { suggestSlug } from '../app/utils/site-slug'
import { guiPrincipal } from '../server/services/agent/principal'
import { capabilities } from '../server/services/policy/capabilities'
import { siteSlug } from '../server/services/multisite/phase1'

describe('create-site screen', () => {
  it('shows Sites to platform operators only', () => {
    const admin = capabilities(guiPrincipal({ id: 'admin', role: 'admin', isOperator: false }))
    const operator = capabilities(guiPrincipal({ id: 'op', role: 'none', isOperator: true }))
    expect(holds(admin, 'system.read')).toBe(false)
    expect(holds(admin, 'users.manage')).toBe(true)
    expect(holds(operator, 'system.read')).toBe(true)
  })
  it('suggests the same address name the server would', () => {
    for (const n of ['Harbour Food Bank', 'Café — Ünïcode!', '  --x--  ']) expect(suggestSlug(n)).toBe(siteSlug(n).replace(/^site$/, ''))
  })
  it('posts to the operator-gated sites API', () => {
    const form = readFileSync('app/components/sites/NewSiteForm.vue', 'utf8')
    expect(form).toContain('site-created-drafts')
    expect(readFileSync('app/pages/global/sites.vue', 'utf8')).toContain('NewSiteForm')
    expect(readFileSync('app/pages/settings/sites.vue', 'utf8')).toContain('/global/sites')
    expect(readFileSync('server/api/v1/sites/index.post.ts', 'utf8')).toContain("'create_site'")
  })
})

