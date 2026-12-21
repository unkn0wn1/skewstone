// ADR 0031: the site switcher and Settings, Sites are the same ops for a session and a token. list_sites is the
// person's switcher list; create_site is for operators, on both surfaces.
import { and, eq } from 'drizzle-orm'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { auditEvents, siteParts } from '../../server/db/schema'
import { readSitePartDoc } from '../../server/services/site-parts'
import type { HeaderDoc } from '../../shared/site-parts'
import { changeScreenPath } from '../../server/services/agent/change-screen'
import { listOpsFor } from '../../server/services/agent/discovery'
import { guiPrincipal, invoke, OPERATIONS } from '../../server/services/agent/operations'
import { tokenById } from '../../server/services/agent/token-store'
import { authenticateAgent, createAgentToken, tokenSiteScope } from '../../server/services/agent/tokens'
import type { ActingAs, ServiceCtx } from '../../server/services/context'
import { importClassicSite } from '../../server/services/multisite/phase1'
import { addMember, provisionSite } from '../../server/services/multisite/sites'
import { setMultisite } from '../../server/services/multisite/state'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { callOperation, code } from '../agent-helpers'
import { singleSiteFixture, type SiteFixture } from './fixture'

const REASON = 'The owner asked for a new site in the chat.'

let f: SiteFixture
let pool: SitePool
let A: ServiceCtx
let B: ServiceCtx
const as = (id: string, role: ActingAs['role'], isOperator = false): ActingAs => ({ id, role, isOperator })
let kate: { onA: ActingAs; onB: ActingAs }
let host: ActingAs

beforeEach(() => {
  f = singleSiteFixture()
  importClassicSite(f.handle.sqlite, f.install)
  const legacy = new SiteRuntime(f.ctx.siteId, { root: f.dir, db: f.path, media: join(f.dir, 'media'), releases: join(f.dir, 'releases'), current: join(f.dir, 'current') } as never, f.handle, createDefaultRegistry())
  pool = new SitePool({ cap: 8, dataRoot: f.dir, migrations: loadMigrationsFromDir, install: f.install, opened: () => legacy })
  setMultisite({ install: f.install, pool, dataRoot: f.dir, rootDomain: null })
  // Kate: publisher on site #1 (A), admin on Harbour (B), nothing on Canal. The host is the platform operator.
  const b = provisionSite(f.install, pool, f.dir, { name: 'Harbour', slug: 'harbour', adminIdentityId: f.people.host.id })
  provisionSite(f.install, pool, f.dir, { name: 'Canal', slug: 'canal', adminIdentityId: f.people.host.id })
  addMember(f.install, pool, b.siteId, f.people.publisher.id, 'admin')
  A = f.ctx
  B = pool.get({ id: b.siteId, slug: b.slug, storageRef: 'v2', status: 'active' }).ctx()
  kate = { onA: as(f.people.publisher.id, 'publisher'), onB: as(f.people.publisher.id, 'admin') }
  host = as(f.people.host.id, 'none', true)
})

afterEach(() => {
  setMultisite(null)
  f.close()
})

const slugs = (r: unknown) => (r as { sites: { slug: string; role: string }[] }).sites.map((s) => [s.slug, s.role])
// Site names are text people wrote, so an agent reply carries the site-content notice next to the list.
const sitesOf = (r: unknown) => (r as { sites: { this_token_can_use?: boolean }[] }).sites
const withoutTokenFlag = (sites: { this_token_can_use?: boolean }[]) => sites.map(({ this_token_can_use: _flag, ...site }) => site)

describe('list_sites and create_site on MCP (ADR 0031)', () => {
  it('list_sites over MCP is exactly the builder switcher list, on every site, whatever the token is limited to', () => {
    const gui = sitesOf(invoke(A, guiPrincipal(kate.onA), 'list_sites', {}))
    expect(gui.every((site) => !('this_token_can_use' in site))).toBe(true)
    expect(slugs({ sites: gui })).toEqual([[expect.any(String), 'publisher'], ['harbour', 'admin']])
    const { secret } = createAgentToken(A, kate.onA, { name: 'Kate\'s Claude' })
    const onAnySite = sitesOf(callOperation(A, authenticateAgent(A, secret, null), 'list_sites'))
    expect(withoutTokenFlag(onAnySite)).toEqual(gui)
    expect(onAnySite.every((site) => site.this_token_can_use)).toBe(true)
    expect(withoutTokenFlag(sitesOf(callOperation(B, authenticateAgent(B, secret, null), 'list_sites')))).toEqual(gui)
    const limited = createAgentToken(A, kate.onA, { name: 'Only here', siteIds: [A.siteId] })
    const limitedSites = sitesOf(callOperation(A, authenticateAgent(A, limited.secret, null), 'list_sites')) as { id: string; slug: string; name: string; this_token_can_use: boolean }[]
    expect(withoutTokenFlag(limitedSites)).toEqual(gui)
    expect(limitedSites.filter((site) => site.this_token_can_use).map((site) => site.id)).toEqual([A.siteId])
    expect(limitedSites.find((site) => site.slug === 'harbour')?.this_token_can_use).toBe(false)
    const scope = tokenSiteScope(A, authenticateAgent(A, limited.secret, null).token)
    const here = limitedSites.find((site) => site.id === A.siteId)!
    expect(scope).toEqual({ all_sites: false, sites: [{ id: A.siteId, slug: here.slug, name: here.name }] })
    expect((callOperation(A, authenticateAgent(A, limited.secret, null), 'get_site') as { you: { site_scope: unknown } }).you.site_scope).toEqual(scope)
    expect(tokenSiteScope(A, authenticateAgent(A, secret, null).token)).toEqual({ all_sites: true })
    // A publisher token reads it too: the switcher has no role gate.
    const onA = authenticateAgent(A, secret, null)
    expect(listOpsFor(onA, OPERATIONS).ops.map((o) => o.name)).toContain('list_sites')
    // The operator sees every site.
    const op = createAgentToken(A, host, { name: 'Host' })
    expect(slugs(callOperation(A, authenticateAgent(A, op.secret, null), 'list_sites')).map(([s]) => s)).toEqual([expect.any(String), 'canal', 'harbour'])
  })

  it('create_site is refused to a site admin on both surfaces, and not listed for their token', async () => {
    const { secret } = createAgentToken(B, kate.onB, { name: 'Kate on Harbour' })
    const onB = authenticateAgent(B, secret, null)
    expect(listOpsFor(onB, OPERATIONS).ops.map((o) => o.name)).not.toContain('create_site')
    expect(await code(() => callOperation(B, onB, 'create_site', { name: 'Lighthouse', reason: REASON }))).toBe('forbidden')
    expect(await code(() => invoke(B, guiPrincipal(kate.onB), 'create_site', { name: 'Lighthouse' }))).toBe('forbidden')
  })

  it('an operator token creates a site; the owner is its first admin, the token works there at once, and both are audited', async () => {
    const { secret, token } = createAgentToken(A, host, { name: 'Host' })
    const agent = authenticateAgent(A, secret, null)
    expect(listOpsFor(agent, OPERATIONS).ops.map((o) => o.name)).toContain('create_site')
    const created = callOperation(A, agent, 'create_site', { name: 'Lighthouse', reason: REASON }) as { siteId: string; slug: string; this_token_can_use: boolean; note: string; next_steps: string[] }
    expect(created.slug).toBe('lighthouse')
    expect(created.this_token_can_use).toBe(true)
    expect(created.note).toContain('can use the new site')
    expect(created.next_steps.join(' ')).toContain('/agent/s/lighthouse/mcp')
    expect(slugs(invoke(A, guiPrincipal(host), 'list_sites', {})).map(([s]) => s)).toContain('lighthouse')
    expect(f.install.prepare("SELECT role FROM memberships WHERE site_id = ? AND identity_id = ? AND status = 'active'").get(created.siteId, host.id)).toEqual({ role: 'admin' })
    expect(f.install.prepare("SELECT actor_identity_id AS who FROM audit_events WHERE site_id = ? AND action = 'site.created'").get(created.siteId)).toEqual({ who: host.id })
    const tool = A.db.select().from(auditEvents).where(and(eq(auditEvents.action, 'agent.tool'), eq(auditEvents.targetId, token.id))).all()
    expect(tool.map((e) => (e.details as { tool: string }).tool)).toContain('create_site')
    const L = pool.get({ id: created.siteId, slug: created.slug, storageRef: 'v2', status: 'active' }).ctx()
    expect(authenticateAgent(L, secret, null).actor).toMatchObject({ id: host.id, isOperator: true })
    const seeded = L.db.select().from(siteParts).all()
    expect(seeded.map((part) => [part.kind, part.key, part.publishedVersionId != null]).sort()).toEqual([
      ['footer', 'footer', true],
      ['header', 'header', true],
      ['menu', 'main', true],
    ])
    const header = seeded.find((part) => part.kind === 'header')
    expect(header && (readSitePartDoc(L, header) as HeaderDoc).menuKey).toBe('main')
    // The same op from the builder: one implementation.
    const fromBuilder = invoke(A, guiPrincipal(host), 'create_site', { name: 'Quay' }) as { slug: string }
    expect(fromBuilder.slug).toBe('quay')
    expect(fromBuilder).not.toHaveProperty('this_token_can_use')
  })

  it('a site-scoped operator token creates a site it cannot use, and its site list stays put', () => {
    const pinned = createAgentToken(A, host, { name: 'Pinned', siteIds: [A.siteId] })
    const agent = authenticateAgent(A, pinned.secret, null)
    const created = callOperation(A, agent, 'create_site', { name: 'Beacon', reason: REASON }) as { siteId: string; slug: string; this_token_can_use: boolean; note: string; next_steps: string[] }
    expect(created.slug).toBe('beacon')
    expect(created.this_token_can_use).toBe(false)
    expect(created.note).toContain('cannot work on the new site')
    expect(created.note).toContain('Settings → Agents')
    expect(created.next_steps.join(' ')).toContain('Settings → Agents')
    expect(tokenById(f.install, pinned.token.id)?.siteIds).toEqual([A.siteId])
    const L = pool.get({ id: created.siteId, slug: created.slug, storageRef: 'v2', status: 'active' }).ctx()
    expect(() => authenticateAgent(L, pinned.secret, null)).toThrow(/limited to other sites/)
    expect(() => authenticateAgent(L, pinned.secret, null)).toThrow(/Settings → Agents/)
  })

  it('a deny rule on "operator" closes create_site to an operator token', async () => {
    const { secret } = createAgentToken(A, host, { name: 'No operator tools', rules: [{ label: 'No operator tools', actions: ['operator'], result: 'deny' }] })
    const agent = authenticateAgent(A, secret, null)
    expect(listOpsFor(agent, OPERATIONS).ops.map((o) => o.name)).not.toContain('create_site')
    expect(await code(() => callOperation(A, agent, 'create_site', { name: 'Lighthouse', reason: REASON }))).toBe('rule_denied')
  })

  it('the change screen names every site once the install has more than one', () => {
    expect(changeScreenPath(A, 'chg_1')).toBe('/s/riverside-community-pantry/settings/agents/changes/chg_1')
    expect(changeScreenPath(B, 'chg_1')).toBe('/s/harbour/settings/agents/changes/chg_1')
  })
})

describe('no site pool', () => {
  it('list_sites is empty and create_site is not set up, for a session and a token alike', async () => {
    setMultisite(null)
    const { secret } = createAgentToken(A, host, { name: 'Host' })
    const agent = authenticateAgent(A, secret, null)
    expect(sitesOf(callOperation(A, agent, 'list_sites'))).toEqual([])
    expect(invoke(A, guiPrincipal(host), 'list_sites', {})).toEqual({ sites: [] })
    expect(await code(() => callOperation(A, agent, 'create_site', { name: 'Lighthouse', reason: REASON }))).toBe('not_set_up')
    expect(await code(() => invoke(A, guiPrincipal(host), 'create_site', { name: 'Lighthouse' }))).toBe('not_set_up')
  })
})
