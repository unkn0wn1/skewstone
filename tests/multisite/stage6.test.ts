// Multisite stage 6 (ADR 0025): provisioning, one sign-in across sites, /api/v1/s/<slug> routing, tokens, the worker
// across sites and separate release trees (install-wide backups: tests/backup.test.ts). Gates 3, 4, 6, 7, 9, 10 and 11 of docs/multisite-scoping.md.
import { existsSync } from 'node:fs'
import { callOperation } from '../agent-helpers'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createEvent, type H3Event } from 'h3'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('nitropack/runtime', () => ({
  defineNitroPlugin: (fn: unknown) => fn,
}))
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { revokeAllSessions } from '../../server/services/auth'
import { authenticateAgent, createAgentToken, setAgentsPaused } from '../../server/services/agent/tokens'
import { enqueueJob, type JobHandlers } from '../../server/services/jobs'
import { checkInstallLogin, createInstallSession, installSessionIdentity } from '../../server/services/multisite/install-sessions'
import { linkInstall } from '../../server/services/install-db'
import { openInstallDb, importClassicSite } from '../../server/services/multisite/phase1'
import { setSessionsRevokedListener } from '../../server/services/multisite/principal'
import { addMember, provisionSite, sitesFor, sweepStuckProvisioning } from '../../server/services/multisite/sites'
import { setMultisite } from '../../server/services/multisite/state'
import { routeSiteRequest } from '../../server/services/multisite/route'
import { revokeInstallSessionsFor } from '../../server/services/multisite/install-sessions'
import { rebuildPublishedSite } from '../../server/services/publish'
import { createFileReleaseWriter, readCurrentReleaseId } from '../../server/services/release'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import { createSite } from '../../server/services/site'
import { setDbHandle } from '../../server/utils/state'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { PASSWORD, singleSiteFixture, type SiteFixture } from './fixture'

type Handler = (event: H3Event) => unknown
let siteMw: Handler
let authMw: Handler
let drainOtherSites: typeof import('../../server/services/worker-handlers').drainOtherSites

beforeAll(async () => {
  siteMw = (await import('../../server/middleware/01.site')).default as Handler
  authMw = (await import('../../server/middleware/api-auth')).default as Handler
  drainOtherSites = (await import('../../server/services/worker-handlers')).drainOtherSites
})

const ORIGIN = 'https://builder.example'
let f: SiteFixture
let install: ReturnType<typeof openInstallDb>
let pool: SitePool
let legacy: SiteRuntime
const env = { ...process.env }

beforeEach(() => {
  f = singleSiteFixture()
  install = f.install
  importClassicSite(f.handle.sqlite, install)
  Object.assign(process.env, { SITEBUILDER_INSTALL_DB: join(f.dir, 'install.db'), SITEBUILDER_ROLES_FROM_INSTALL: '1', SITEBUILDER_MULTISITE: '1', SITEBUILDER_ORIGIN: ORIGIN })
  setDbHandle(f.handle, f.path)
  legacy = new SiteRuntime(f.ctx.siteId, { root: f.dir, db: f.path, media: join(f.dir, 'media'), releases: join(f.dir, 'releases'), current: join(f.dir, 'current') } as never, f.handle, createDefaultRegistry())
  pool = new SitePool({ cap: 8, dataRoot: f.dir, migrations: loadMigrationsFromDir, install, opened: () => legacy })
  setMultisite({ install, pool, dataRoot: f.dir, rootDomain: 'skewstone.com' })
  setSessionsRevokedListener((id) => revokeInstallSessionsFor(install, id))
})

afterEach(() => {
  setMultisite(null)
  setSessionsRevokedListener(null)
  install.close()
  f.close()
  process.env = { ...env }
})

const provision = (slug: string) => provisionSite(install, pool, f.dir, { name: `Site ${slug}`, slug, adminIdentityId: f.people.host.id, rootDomain: 'skewstone.com' })

function request(path: string, opts: { token?: string; method?: string; origin?: string } = {}) {
  const headers: Record<string, string> = {}
  if (opts.token) headers.cookie = `sb_session=${opts.token}`
  if (opts.origin) headers.origin = opts.origin
  const res = { statusCode: 200 } as ServerResponse
  const event = createEvent({ headers, url: path, method: opts.method ?? 'GET', socket: {} } as unknown as IncomingMessage, res)
  routeSiteRequest(event)
  const body = siteMw(event) ?? authMw(event)
  return { event, body, status: res.statusCode, site: (event.context.site as SiteRuntime | undefined)?.siteId, actor: event.context.actor as { role: string } | undefined }
}

describe('provisioning (gate 3)', () => {
  it('creates a v2 site with its own file, starter page types, first admin and built-in address', () => {
    const { siteId, slug } = provision('harbour')
    expect(slug).toBe('harbour')
    const row = install.prepare('SELECT status, storage_ref FROM sites WHERE id = ?').get(siteId) as { status: string; storage_ref: string }
    expect(row).toEqual({ status: 'active', storage_ref: 'v2' })
    expect(existsSync(join(f.dir, 'sites', siteId, 'site.db'))).toBe(true)
    const rt = pool.get({ id: siteId, slug, storageRef: 'v2', status: 'active' })
    expect(rt.handle.sqlite.prepare('SELECT id FROM sites').all()).toEqual([{ id: siteId }])
    expect((rt.handle.sqlite.prepare('SELECT count(*) AS n FROM templates').get() as { n: number }).n).toBeGreaterThan(0)
    const parts = rt.handle.sqlite.prepare('SELECT kind, key, published_version_id AS published FROM site_parts ORDER BY kind').all() as { kind: string; key: string; published: string | null }[]
    expect(parts.map((part) => [part.kind, part.key, part.published != null])).toEqual([
      ['footer', 'footer', true],
      ['header', 'header', true],
      ['menu', 'main', true],
    ])
    const headerDoc = JSON.parse((rt.handle.sqlite.prepare("SELECT v.doc AS doc FROM site_parts sp JOIN versions v ON v.id = sp.published_version_id WHERE sp.kind = 'header'").get() as { doc: string }).doc) as { menuKey: string }
    expect(headerDoc.menuKey).toBe('main')
    expect(install.prepare('SELECT role FROM memberships WHERE site_id = ? AND identity_id = ?').get(siteId, f.people.host.id)).toEqual({ role: 'admin' })
    expect(install.prepare("SELECT hostname FROM domains WHERE site_id = ? AND status = 'active'").get(siteId)).toEqual({ hostname: 'harbour.skewstone.com' })
    // Site #1's file is untouched.
    expect(f.handle.sqlite.prepare('SELECT count(*) AS n FROM sites').get()).toEqual({ n: 1 })
  })

  it('can skip the starter site parts', () => {
    const { siteId, slug } = provisionSite(install, pool, f.dir, { name: 'Bare', slug: 'bare', adminIdentityId: f.people.host.id, rootDomain: 'skewstone.com', starterSiteParts: false })
    const rt = pool.get({ id: siteId, slug, storageRef: 'v2', status: 'active' })
    expect(rt.handle.sqlite.prepare('SELECT count(*) AS n FROM site_parts').get()).toEqual({ n: 0 })
  })

  it('keeps site #1 on the process runtime after its row says v2', () => {
    const row = install.prepare('SELECT slug FROM sites WHERE id = ?').get(f.ctx.siteId) as { slug: string }
    install.prepare("UPDATE sites SET storage_ref = 'v2' WHERE id = ?").run(f.ctx.siteId)
    const rt = pool.get({ id: f.ctx.siteId, slug: row.slug, storageRef: 'v2', status: 'active' })
    expect(rt).toBe(legacy)
    expect(pool.size()).toBe(0)
  })

  it('refuses reserved, taken and tombstoned slugs, and sweeps a site stuck in provisioning', () => {
    expect(() => provision('api')).toThrow(/reserved/)
    provision('harbour')
    expect(() => provision('harbour')).toThrow(/taken/)
    install.prepare("INSERT INTO sites (id, slug, name, status, storage_ref, created_at) VALUES ('site_stuck00', 'stuck', 'Stuck', 'provisioning', 'v2', '2026-01-01T00:00:00Z')").run()
    expect(sweepStuckProvisioning(install, pool, f.dir)).toEqual(['site_stuck00'])
    expect(install.prepare('SELECT 1 FROM sites WHERE slug = ?').get('stuck')).toBeUndefined()
    expect(provision('stuck').slug).toBe('stuck')
  })

  it('lets the same slug be provisioned again after a failure before the site is usable', () => {
    vi.spyOn(pool, 'get').mockImplementationOnce(() => {
      throw new Error('disk full')
    })
    expect(() => provision('harbour')).toThrow(/disk full/)
    expect(install.prepare('SELECT 1 FROM sites WHERE slug = ?').get('harbour')).toBeUndefined()
    expect(install.prepare('SELECT 1 FROM slug_tombstones WHERE slug = ?').get('harbour')).toBeUndefined()
    expect(provision('harbour').slug).toBe('harbour')
  })

  it('reclaims a slug left deleted by an older failed provision that never went live', () => {
    install.prepare("INSERT INTO sites (id, slug, name, status, storage_ref, created_at, deleted_at) VALUES ('site_failed1', 'harbour', 'Harbour', 'deleted', 'v2', '2026-01-01T00:00:00Z', '2026-01-01T00:00:01Z')").run()
    install.prepare("INSERT INTO slug_tombstones (slug, released_at) VALUES ('harbour', '2026-01-01T00:00:01Z')").run()
    expect(provision('harbour').slug).toBe('harbour')
    expect(install.prepare("SELECT status FROM sites WHERE slug = 'harbour'").pluck().get()).toBe('active')
  })

  it('keeps holding the slug of a deleted site that was once published', () => {
    install.prepare("INSERT INTO sites (id, slug, name, status, storage_ref, created_at, deleted_at, last_published_at) VALUES ('site_wentlive', 'harbour', 'Harbour', 'deleted', 'v2', '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z', '2026-01-15T00:00:00Z')").run()
    install.prepare("INSERT INTO slug_tombstones (slug, released_at) VALUES ('harbour', '2026-02-01T00:00:00Z')").run()
    expect(() => provision('harbour')).toThrow()
    expect(install.prepare("SELECT status FROM sites WHERE id = 'site_wentlive'").pluck().get()).toBe('deleted')
  })
})

describe('one sign-in across sites (gates 4 and 11)', () => {
  it('one session acts on each site with that site role; a non-member gets 404; unknown slugs 404', () => {
    const { siteId } = provision('harbour')
    addMember(install, pool, siteId, f.people.designer.id, 'admin')
    const who = checkInstallLogin(install, f.people.designer.email, PASSWORD)!
    const { token } = createInstallSession(install, who.id)

    const onLegacy = request('/api/v1/pages', { token })
    expect(onLegacy.actor?.role).toBe('designer')
    expect(onLegacy.site).toBe(f.ctx.siteId)

    const onB = request('/api/v1/s/harbour/pages?x=1', { token })
    expect(onB.body).toBeUndefined()
    expect(onB.actor?.role).toBe('admin')
    expect(onB.site).toBe(siteId)
    expect(onB.event.path).toBe('/api/v1/pages?x=1')
    expect(sitesFor(install, who.id, false).map((s) => s.slug).sort()).toEqual(['harbour', install.prepare('SELECT slug FROM sites WHERE id = ?').pluck().get(f.ctx.siteId)].sort())

    const kate = createInstallSession(install, checkInstallLogin(install, f.people.publisher.email, PASSWORD)!.id).token
    expect(request('/api/v1/pages', { token: kate }).actor?.role).toBe('publisher')
    const hidden = request('/api/v1/s/harbour/pages', { token: kate })
    expect(hidden.status).toBe(404)
    expect(hidden.actor).toBeUndefined()
    expect(request('/api/v1/s/harbour/pages').status).toBe(404)
    expect(request('/api/v1/s/nowhere/pages', { token }).status).toBe(404)
  })

  it('serves the builder app for /s/<slug> pages, but leaves preview-host /s/ links to the preview route', async () => {
    const pagesReq = request('/s/harbour/pages')
    expect(pagesReq.event.path).toBe('/pages')
    expect(pagesReq.event.context.sitePagePath).toBe('/pages')

    const formsReq = request('/s/harbour/forms')
    expect(formsReq.event.path).toBe('/pages')
    expect(formsReq.event.context.sitePagePath).toBe('/forms')

    const formDetailReq = request('/s/harbour/forms/123?tab=embed')
    expect(formDetailReq.event.path).toBe('/pages')
    expect(formDetailReq.event.context.sitePagePath).toBe('/forms/123')

    const rootReq = request('/s/harbour')
    expect(rootReq.event.path).toBe('/pages')
    expect(rootReq.event.context.sitePagePath).toBe('/')

    const res = { statusCode: 200 } as ServerResponse
    const preview = createEvent({ headers: { 'x-skewstone-surface': 'preview' }, url: '/s/abc123', method: 'GET', socket: {} } as unknown as IncomingMessage, res)
    routeSiteRequest(preview)
    siteMw(preview)
    expect(preview.path).toBe('/s/abc123')
    expect(preview.context.sitePagePath).toBeUndefined()

    // Production builder CSP honors sitePagePath so /s/<slug>/forms gets frame-src 'self' https:.
    type RenderHook = (
      response: { body?: unknown; headers?: Record<string, unknown> },
      context: { event: H3Event },
    ) => Promise<void>
    let renderHook: RenderHook | undefined
    const cspPlugin = (await import('../../server/plugins/03.builder-csp')).default as unknown as (nitro: {
      hooks: { hook: (name: string, fn: RenderHook) => void }
    }) => void
    cspPlugin({
      hooks: {
        hook(name, fn) {
          if (name === 'render:response') renderHook = fn
        },
      },
    })
    process.env.NODE_ENV = 'production'
    const formsResp: { body: string; headers: Record<string, unknown> } = {
      body: '<html><script>1</script></html>',
      headers: { 'content-type': 'text/html; charset=utf-8' },
    }
    await renderHook!(formsResp, { event: formsReq.event })
    expect(String(formsResp.headers['content-security-policy'])).toContain("frame-src 'self' https:")

    const pagesResp: { body: string; headers: Record<string, unknown> } = {
      body: '<html><script>1</script></html>',
      headers: { 'content-type': 'text/html; charset=utf-8' },
    }
    await renderHook!(pagesResp, { event: pagesReq.event })
    expect(String(pagesResp.headers['content-security-policy'])).toContain("frame-src 'self';")
  })

  it('writes under /api/v1/s/<slug> need the builder Origin', () => {
    provision('harbour')
    const { token } = createInstallSession(install, f.people.host.id)
    expect(request('/api/v1/s/harbour/pages', { token, method: 'POST', origin: 'https://evil.example' }).status).toBe(403)
    expect(request('/api/v1/s/harbour/pages', { token, method: 'POST', origin: ORIGIN }).actor?.role).toBe('admin')
  })

  it('revoking all of a person\'s sessions on site #1 signs them out everywhere', () => {
    const { token } = createInstallSession(install, f.people.designer.id)
    expect(installSessionIdentity(install, token)?.id).toBe(f.people.designer.id)
    revokeAllSessions(f.ctx, f.people.designer.id)
    expect(installSessionIdentity(install, token)).toBeNull()
  })
})

describe('tokens (gate 7)', () => {
  it("a token for site #1 is refused on site B; pausing agents on #1 leaves B's running", () => {
    const { siteId, slug } = provision('harbour')
    const b = pool.get({ id: siteId, slug, storageRef: 'v2', status: 'active' }).ctx()
    const host = { id: f.people.host.id, role: 'admin' as const, isOperator: true }
    const adminA = { id: f.people.admin.id, role: 'admin' as const, isOperator: false }
    const tokenA = createAgentToken(f.ctx, adminA, { name: 'A bot', access: 'draft' } as never).secret as string
    const tokenB = createAgentToken(b, host, { name: 'B bot', access: 'draft' } as never).secret as string
    expect(() => authenticateAgent(b, tokenA, null)).toThrow()
    expect(authenticateAgent(b, tokenB, null)).toBeTruthy()
    setAgentsPaused(f.ctx, adminA, true)
    expect(() => authenticateAgent(f.ctx, tokenA, null)).toThrow()
    expect(authenticateAgent(b, tokenB, null)).toBeTruthy()
  })
})

describe('minted tokens stay on their site (gate 7)', () => {
  it("a token on site B creates an active publisher there and mints their token; it works on B only", () => {
    const { siteId, slug } = provision('harbour')
    const b = pool.get({ id: siteId, slug, storageRef: 'v2', status: 'active' }).ctx()
    const host = { id: f.people.host.id, role: 'admin' as const, isOperator: true }
    const agentB = authenticateAgent(b, createAgentToken(b, host, { name: 'B bot', access: 'draft' } as never).secret as string, null)
    const reason = 'The owner asked for a publisher on harbour.'
    const made = callOperation(b, agentB, 'invite_user', { email: 'pub-bot@example.org', name: 'Pub Bot', role: 'publisher', active: true, reason }) as { user: { id: string; status: string }; inviteUrl?: string }
    expect(made.user.status).toBe('active')
    expect(made.inviteUrl).toBeUndefined()
    const minted = callOperation(b, agentB, 'create_token', { name: 'Pub AI', owner_user_id: made.user.id, reason }) as { secret: string }
    expect(authenticateAgent(b, minted.secret, null).actor).toMatchObject({ id: made.user.id, role: 'publisher' })
    expect(() => authenticateAgent(f.ctx, minted.secret, null)).toThrow()
    // On site #1 the new person has no membership, so no token can be minted for them there.
    const adminA = { id: f.people.admin.id, role: 'admin' as const, isOperator: false }
    expect(() => createAgentToken(f.ctx, adminA, { name: 'x', ownerUserId: made.user.id } as never)).toThrow()
  })
})

describe('worker and releases (gates 6, 9 and 10)', () => {
  it('jobs for two sites both drain, and one site failing does not stop the other', async () => {
    const a = provision('alpha')
    const c = provision('gamma')
    const rtA = pool.get({ id: a.siteId, slug: 'alpha', storageRef: 'v2', status: 'active' })
    const rtC = pool.get({ id: c.siteId, slug: 'gamma', storageRef: 'v2', status: 'active' })
    enqueueJob(rtA.ctx(), 'bin_cleanup', {})
    enqueueJob(rtC.ctx(), 'bin_cleanup', {})
    const boom = new Proxy({}, { get: () => { throw new Error('site A is broken') } }) as JobHandlers
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    await drainOtherSites({ install, pool, dataRoot: f.dir, rootDomain: null }, new Map([[a.siteId, boom]]))
    errors.mockRestore()
    const state = (rt: SiteRuntime) => rt.handle.sqlite.prepare("SELECT state FROM jobs WHERE kind = 'bin_cleanup'").pluck().get()
    expect(state(rtC)).toBe('done')
    // A's job stays leased and is retried when the lease runs out; it did not hold up C.
    expect(state(rtA)).not.toBe('done')
  })

  it('two sites publish into separate trees and flip current independently', async () => {
    const sites = ['alpha', 'gamma'].map((slug) => {
      const { siteId } = provision(slug)
      const rt = pool.get({ id: siteId, slug, storageRef: 'v2', status: 'active' })
      return { rt, writer: createFileReleaseWriter(rt.paths.root, { mediaDir: rt.paths.media }) }
    })
    for (const s of sites) await rebuildPublishedSite(s.rt.ctx(), s.writer)
    const [a, c] = sites.map((s) => readCurrentReleaseId(s.rt.paths.root))
    expect(a).toBeTruthy()
    expect(c).toBeTruthy()
    expect(sites[0]!.rt.paths.root).not.toBe(sites[1]!.rt.paths.root)
    await rebuildPublishedSite(sites[0]!.rt.ctx(), sites[0]!.writer)
    expect(readCurrentReleaseId(sites[0]!.rt.paths.root)).not.toBe(a)
    expect(readCurrentReleaseId(sites[1]!.rt.paths.root)).toBe(c)
    expect(existsSync(join(f.dir, 'current'))).toBe(false)
  })

})

describe('site pool', () => {
  it('evicts the least recently used site over the cap but keeps one with queued jobs', () => {
    const small = new SitePool({ cap: 1, dataRoot: f.dir, migrations: loadMigrationsFromDir, install, opened: () => legacy, hasPendingJobs: (rt) => !!rt.handle.sqlite.prepare("SELECT 1 FROM jobs WHERE state = 'queued'").get() })
    const one = small.get({ id: 'site_poolaaa1', slug: 'p1', storageRef: 'v2', status: 'active' })
    createSite(one.ctx(), { id: 'site_poolaaa1', name: 'P1' })
    enqueueJob(one.ctx(), 'bin_cleanup', {})
    small.get({ id: 'site_poolbbb2', slug: 'p2', storageRef: 'v2', status: 'active' })
    expect(small.has('site_poolaaa1')).toBe(true)
    small.get({ id: 'site_poolccc3', slug: 'p3', storageRef: 'v2', status: 'active' })
    expect(small.has('site_poolbbb2')).toBe(false)
    small.closeAll()
  })
})
