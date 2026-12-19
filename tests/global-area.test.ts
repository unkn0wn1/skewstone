// PR 1 of the Global area: install site list, archive/restore, system status, operator-only policy, token pin.
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { agentPrincipal } from '../server/services/agent/principal'
import type { ActingAs, ServiceCtx } from '../server/services/context'
import { AppError } from '../server/services/errors'
import { importClassicSite } from '../server/services/multisite/phase1'
import { provisionSite, sitesFor } from '../server/services/multisite/sites'
import { setMultisite } from '../server/services/multisite/state'
import { authorise } from '../server/services/policy/authorise'
import { definedOperation } from '../server/services/ops/registry'
import { SitePool } from '../server/services/site-pool'
import { SiteRuntime } from '../server/services/site-runtime'
import { setLastPublishedAt } from '../server/repos/install-sites'
import { syncEdgeConfig } from '../server/services/multisite/edge-sync'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { can } from '../shared/roles'
import { callOperation, code } from './agent-helpers'
import { singleSiteFixture, type SiteFixture } from './multisite/fixture'

const REASON = 'The owner asked to take this site offline.'

let f: SiteFixture
let pool: SitePool
let harbourId: string
const as = (id: string, role: ActingAs['role'], isOperator = false): ActingAs => ({ id, role, isOperator })

beforeEach(() => {
  f = singleSiteFixture()
  importClassicSite(f.handle.sqlite, f.install)
  const legacy = new SiteRuntime(f.ctx.siteId, { root: f.dir, db: f.path, media: join(f.dir, 'media'), releases: join(f.dir, 'releases'), current: join(f.dir, 'current') } as never, f.handle, createDefaultRegistry())
  pool = new SitePool({ cap: 8, dataRoot: f.dir, migrations: loadMigrationsFromDir, install: f.install, opened: () => legacy })
  setMultisite({ install: f.install, pool, dataRoot: f.dir, rootDomain: 'example.org' })
  harbourId = provisionSite(f.install, pool, f.dir, { name: 'Harbour', slug: 'harbour', adminIdentityId: f.people.host.id, rootDomain: 'example.org' }).siteId
  mkdirSync(join(f.dir, 'edge'), { recursive: true })
})

afterEach(() => {
  setMultisite(null)
  f.close()
})

function err(fn: () => unknown): AppError {
  try {
    fn()
  } catch (e) {
    if (e instanceof AppError) return e
    throw e
  }
  throw new Error('expected a refusal')
}

describe('global policy', () => {
  it('lets an operator list install sites and refuses a site admin', () => {
    const op = definedOperation('list_install_sites')!
    expect(() => authorise(guiPrincipal(as(f.people.host.id, 'none', true)), op, {})).not.toThrow()
    expect(err(() => authorise(guiPrincipal(as(f.people.admin.id, 'admin')), op, {})).message).toBe('Only an operator can do that.')
  })

  it('makes backups.manage operator-only, including on a one-site install', () => {
    expect(can({ role: 'admin', isOperator: false }, 'backups.manage')).toBe(false)
    expect(can({ role: 'admin', isOperator: true }, 'backups.manage')).toBe(true)
  })
})

describe('list_install_sites and set_site_status', () => {
  it('includes an archived site and last_published_at; list_sites does not include the archived site', async () => {
    const host = as(f.people.host.id, 'none', true)
    setLastPublishedAt(f.install, harbourId, '2026-12-10T00:00:00.000Z')
    invoke(f.ctx, guiPrincipal(host), 'set_site_status', { site_id: harbourId, status: 'archived', reason: REASON })
    const listed = invoke(f.ctx, guiPrincipal(host), 'list_install_sites', {}) as { sites: { id: string; status: string; lastPublishedAt: string | null }[] }
    expect(listed.sites.find((s) => s.id === harbourId)).toMatchObject({ status: 'archived', lastPublishedAt: '2026-12-10T00:00:00.000Z' })
    expect(sitesFor(f.install, host.id, true).map((s) => s.id)).not.toContain(harbourId)
    expect(await code(() => invoke(f.ctx, guiPrincipal(as(f.people.admin.id, 'admin')), 'list_install_sites', {}))).toBe('forbidden')
  })

  it('rewrites the edge so an archived host is gone, and restore puts it back', () => {
    const host = as(f.people.host.id, 'none', true)
    syncEdgeConfig({ install: f.install, dataRoot: f.dir })
    expect(readFileSync(join(f.dir, 'edge', 'sites.conf'), 'utf8')).toContain('harbour.example.org')
    invoke(f.ctx, guiPrincipal(host), 'set_site_status', { site_id: harbourId, status: 'archived', reason: REASON })
    expect(readFileSync(join(f.dir, 'edge', 'sites.conf'), 'utf8')).not.toContain('harbour.example.org')
    invoke(f.ctx, guiPrincipal(host), 'set_site_status', { site_id: harbourId, status: 'active', reason: 'The owner asked to put this site back.' })
    expect(readFileSync(join(f.dir, 'edge', 'sites.conf'), 'utf8')).toContain('harbour.example.org')
  })

  it('refuses to archive the last active site', () => {
    const host = as(f.people.host.id, 'none', true)
    invoke(f.ctx, guiPrincipal(host), 'set_site_status', { site_id: harbourId, status: 'archived', reason: REASON })
    const last = err(() => invoke(f.ctx, guiPrincipal(host), 'set_site_status', { site_id: f.ctx.siteId, status: 'archived', reason: REASON }))
    expect(last.code).toBe('invalid_state')
  })
})

describe('get_system_status', () => {
  it('returns one entry per site, not only the door site', () => {
    const host = as(f.people.host.id, 'none', true)
    const status = invoke(f.ctx, guiPrincipal(host), 'get_system_status', {}) as { sites: { id: string }[]; databasePath: string | null }
    expect(status.sites.map((s) => s.id).sort()).toEqual([f.ctx.siteId, harbourId].sort())
    expect(status.databasePath).toBe(f.dir)
  })
})

describe('pinned operator token', () => {
  it('cuts install reads to the pin and refuses archive of a site outside it', async () => {
    const host = as(f.people.host.id, 'none', true)
    const made = createAgentToken(f.ctx, host, { name: 'Door only', access: 'draft', siteIds: [f.ctx.siteId] })
    const agent = authenticateAgent(f.ctx, made.secret, null)
    const listed = callOperation(f.ctx, agent, 'list_install_sites') as { sites: { id: string }[] }
    expect(listed.sites.map((s) => s.id)).toEqual([f.ctx.siteId])
    const status = callOperation(f.ctx, agent, 'get_system_status') as { sites: { id: string }[] }
    expect(status.sites.map((s) => s.id)).toEqual([f.ctx.siteId])
    expect(await code(() => callOperation(f.ctx, agent, 'set_site_status', { site_id: harbourId, status: 'archived', reason: REASON }))).toBe('forbidden')
    expect(await code(() => callOperation(f.ctx, agent, 'set_site_status', { site_id: f.ctx.siteId, status: 'archived', reason: REASON }))).toBe('ok')
    expect(agentPrincipal(agent, 'rest').tokenId).toBe(made.token.id)
  })
})
