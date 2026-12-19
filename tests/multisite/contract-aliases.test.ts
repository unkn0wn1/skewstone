// Short addresses choose a site, and 410 only when they cannot.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { createEvent } from 'h3'
import { afterEach, describe, expect, it } from 'vitest'
import { sha256 } from '../../server/services/auth'
import { createAgentToken } from '../../server/services/agent/tokens'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { createInstallSession } from '../../server/services/multisite/install-sessions'
import { importClassicSite } from '../../server/services/multisite/phase1'
import { routeSiteRequest } from '../../server/services/multisite/route'
import { resolveShortAddress, type ShortFacts } from '../../server/services/multisite/short-address'
import { addMember, provisionSite, removeMember } from '../../server/services/multisite/sites'
import { setMultisite, useMultisite } from '../../server/services/multisite/state'
import type { ActingAs } from '../../server/services/context'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import siteMw from '../../server/middleware/01.site'
import { setDbHandle } from '../../server/utils/state'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { plainPathTarget, showSiteSwitcher, siteHomePath, stayOnSiteTarget } from '../../app/utils/site-switcher'
import { snippetSiteSlug } from '../../app/utils/ai-access'
import { singleSiteFixture, type SiteFixture } from './fixture'

const hostActor = (id: string): ActingAs => ({ id, role: 'none', isOperator: true })

function request(path: string, headers: Record<string, string> = {}) {
  const res = { statusCode: 200 } as ServerResponse
  const event = createEvent({ headers, url: path, method: 'POST', socket: {} } as unknown as IncomingMessage, res)
  return { event, res }
}

function facts(path: string, headers: Record<string, string> = {}): ShortFacts {
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(headers.authorization ?? '')?.[1] ?? null
  const sessionToken = /(?:^|;\s*)sb_session=([^;]+)/.exec(headers.cookie ?? '')?.[1] ?? null
  return { path, bearer, sessionToken, host: null }
}

describe('short addresses', () => {
  let f: SiteFixture
  const close = () => {
    setMultisite(null)
    f?.close()
  }
  afterEach(close)

  function boot(second: boolean) {
    f = singleSiteFixture()
    importClassicSite(f.handle.sqlite, f.install)
    setDbHandle(f.handle, f.path)
    const legacy = new SiteRuntime(f.ctx.siteId, { root: f.dir, db: f.path, media: join(f.dir, 'media'), releases: join(f.dir, 'releases'), current: join(f.dir, 'current') } as never, f.handle, createDefaultRegistry())
    const pool = new SitePool({ cap: 8, dataRoot: f.dir, migrations: loadMigrationsFromDir, install: f.install, opened: () => legacy })
    const harbour = second ? provisionSite(f.install, pool, f.dir, { name: 'Harbour', slug: 'harbour', adminIdentityId: f.people.host.id }) : null
    const slug = (f.install.prepare('SELECT slug FROM sites WHERE id = ?').get(f.ctx.siteId) as { slug: string }).slug
    setMultisite({ install: f.install, pool, dataRoot: f.dir, rootDomain: null })
    return { harbour, slug, pool }
  }

  it('one site: /agent/mcp and /api/v1/pages are that site, with no credential', () => {
    const { slug } = boot(false)
    for (const path of ['/agent/mcp', '/api/v1/pages', '/pages']) {
      const { event, res } = request(path)
      const decision = resolveShortAddress(facts(path))
      if (path === '/pages') {
        expect(decision.kind).toBe('none')
      } else {
        expect(decision).toMatchObject({ kind: 'use', site: { id: f.ctx.siteId, slug } })
        siteMw(event)
        expect(res.statusCode).toBe(200)
        expect((event.context.site as { siteId: string }).siteId).toBe(f.ctx.siteId)
      }
    }
  })

  it('several sites and no credential: 410 on /agent/mcp, 401 on the API, login still passes', () => {
    const { slug } = boot(true)
    const mcp = request('/agent/mcp')
    const refused = resolveShortAddress(facts('/agent/mcp'))
    expect(refused).toMatchObject({ kind: 'refuse', status: 410 })
    if (refused.kind === 'refuse') expect(refused.body.error.message).toContain(`/agent/s/${slug}/mcp`)
    siteMw(mcp.event)
    expect(mcp.res.statusCode).toBe(410)

    const v1ref = resolveShortAddress(facts('/agent/v1/pages'))
    if (v1ref.kind === 'refuse') expect(v1ref.body.error.message).toContain(`/agent/s/${slug}/v1`)

    expect(resolveShortAddress(facts('/api/v1/pages'))).toMatchObject({ kind: 'refuse', status: 401 })

    expect(resolveShortAddress(facts('/api/v1/auth/login')).kind).toBe('none')
    expect(resolveShortAddress(facts('/api/v1/auth/oidc/callback')).kind).toBe('none')
    expect(resolveShortAddress(facts('/api/v1/auth/oidc/start')).kind).toBe('none')
    expect(resolveShortAddress(facts('/api/v1/auth/oidc/providers')).kind).toBe('none')
  })

  it('a session opens the last site, and a token for one site wins over that session', () => {
    const { harbour } = boot(true)
    if (!harbour) throw new Error('harbour')
    const session = createInstallSession(f.install, f.people.host.id)
    f.install.prepare('UPDATE sessions SET last_site_id = ? WHERE id = ?').run(harbour.siteId, sha256(session.token))
    const sessionHeaders = { cookie: `sb_session=${session.token}` }
    expect(resolveShortAddress(facts('/agent/mcp', sessionHeaders))).toMatchObject({ kind: 'use', site: { id: harbour.siteId, slug: 'harbour' } })

    const pinned = createAgentToken(f.ctx, hostActor(f.people.host.id), { name: 'First only', access: 'read', siteIds: [f.ctx.siteId] })
    const both = { cookie: `sb_session=${session.token}`, authorization: `Bearer ${pinned.secret}` }
    expect(resolveShortAddress(facts('/agent/mcp', both))).toMatchObject({ kind: 'use', site: { id: f.ctx.siteId } })
    expect(JSON.stringify(resolveShortAddress(facts('/agent/mcp', both)))).not.toContain(pinned.secret)
  })

  it('a token for several sites, or every site, is refused and does not use the last builder site', () => {
    const { harbour, slug } = boot(true)
    if (!harbour) throw new Error('harbour')
    const session = createInstallSession(f.install, f.people.host.id)
    f.install.prepare('UPDATE sessions SET last_site_id = ? WHERE id = ?').run(harbour.siteId, sha256(session.token))
    const wide = createAgentToken(f.ctx, hostActor(f.people.host.id), { name: 'All', access: 'read' })
    const several = createAgentToken(f.ctx, hostActor(f.people.host.id), { name: 'Two', access: 'read', siteIds: [f.ctx.siteId, harbour.siteId] })
    for (const secret of [wide.secret, several.secret]) {
      const decision = resolveShortAddress(facts('/agent/mcp', { cookie: `sb_session=${session.token}`, authorization: `Bearer ${secret}` }))
      expect(decision.kind).toBe('refuse')
      if (decision.kind === 'refuse') {
        expect(decision.status).toBe(410)
        expect(decision.body.error.message).toContain('/agent/s/')
        expect(decision.body.error.message).not.toContain(secret)
      }
    }
    const namedDecision = resolveShortAddress(facts('/agent/mcp', { authorization: `Bearer ${several.secret}` }))
    if (namedDecision.kind === 'refuse') expect(namedDecision.body.error.message).toContain(`/agent/s/${slug}/mcp`)
  })

  it('a member of only the second site lands there, and a last site they can no longer open falls back', () => {
    const { harbour, slug, pool } = boot(true)
    if (!harbour) throw new Error('harbour')
    addMember(f.install, pool, harbour.siteId, f.people.designer.id, 'designer')
    removeMember(f.install, f.ctx.siteId, f.people.designer.id)
    const only = createInstallSession(f.install, f.people.designer.id)
    expect(resolveShortAddress(facts('/api/v1/pages', { cookie: `sb_session=${only.token}` }))).toMatchObject({ kind: 'use', site: { id: harbour.siteId, slug: 'harbour' } })

    const session = createInstallSession(f.install, f.people.publisher.id)
    f.install.prepare('UPDATE sessions SET last_site_id = ? WHERE id = ?').run(harbour.siteId, sha256(session.token))
    expect(resolveShortAddress(facts('/api/v1/pages', { cookie: `sb_session=${session.token}` }))).toMatchObject({ kind: 'use', site: { slug } })
  })

  it('opening /s/<slug>, /api/v1/s/<slug> or /agent/s/<slug> remembers the site', () => {
    const { harbour } = boot(true)
    if (!harbour) throw new Error('harbour')
    const session = createInstallSession(f.install, f.people.host.id)
    const cookie = `sb_session=${session.token}`
    for (const path of ['/s/harbour/pages', '/api/v1/s/harbour/pages', '/agent/s/harbour/mcp']) {
      f.install.prepare('UPDATE sessions SET last_site_id = NULL WHERE id = ?').run(sha256(session.token))
      const { event } = request(path, { cookie })
      routeSiteRequest(event, session.token)
      const row = f.install.prepare('SELECT last_site_id FROM sessions WHERE id = ?').get(sha256(session.token)) as { last_site_id: string }
      expect(row.last_site_id).toBe(harbour.siteId)
    }
    const preview = request('/s/harbour/pages', { cookie, 'x-skewstone-surface': 'preview' })
    f.install.prepare('UPDATE sessions SET last_site_id = NULL WHERE id = ?').run(sha256(session.token))
    routeSiteRequest(preview.event, session.token)
    const left = f.install.prepare('SELECT last_site_id FROM sessions WHERE id = ?').get(sha256(session.token)) as { last_site_id: string | null }
    expect(left.last_site_id).toBeNull()
    expect(useMultisite()?.pool).toBeTruthy()
  })
})

describe('the site switcher stays hidden at one site', () => {
  it('shows the switcher only from two sites, and a plain path follows the last site', () => {
    expect(showSiteSwitcher(0)).toBe(false)
    expect(showSiteSwitcher(1)).toBe(false)
    expect(showSiteSwitcher(2)).toBe(true)
    expect(siteHomePath(1, { slug: 'harbour' })).toBe('/pages')
    expect(siteHomePath(2, { slug: 'harbour' })).toBe('/s/harbour/pages')
    const sites = [
      { slug: 'riverside', legacy: true },
      { slug: 'harbour', legacy: false },
    ]
    // One site they can open: stay on the plain path. The short address is that site.
    expect(plainPathTarget('/pages', false, [sites[1]!], 'harbour', 'harbour')).toBeNull()
    expect(plainPathTarget('/pages', false, sites, 'riverside', 'harbour')).toBeNull()
    expect(plainPathTarget('/settings', false, sites, 'harbour', 'riverside')).toBe('/s/harbour/settings')
    expect(plainPathTarget('/global', false, sites, 'harbour', 'riverside')).toBeNull()
    expect(plainPathTarget('/global/sites', false, sites, 'harbour', 'riverside')).toBeNull()
    expect(plainPathTarget('/pages', true, sites, 'harbour', 'riverside')).toBeNull()
    // A plain link from /s/harbour/… stays on harbour, except Global, which has no /s/<slug> route.
    expect(stayOnSiteTarget('harbour', false, '/media?tab=2')).toBe('/s/harbour/media?tab=2')
    expect(stayOnSiteTarget('harbour', false, '/global')).toBeNull()
    expect(stayOnSiteTarget('harbour', false, '/global/people')).toBeNull()
    expect(stayOnSiteTarget('harbour', false, '/login')).toBeNull()
    expect(stayOnSiteTarget('harbour', true, '/s/harbour/pages')).toBeNull()
    expect(stayOnSiteTarget(null, false, '/pages')).toBeNull()
    expect(snippetSiteSlug('/pages', sites)).toBe('riverside')
    expect(snippetSiteSlug('/pages', [sites[0]!])).toBeNull()
    expect(snippetSiteSlug('/s/harbour/pages', sites)).toBeNull()
  })
})
