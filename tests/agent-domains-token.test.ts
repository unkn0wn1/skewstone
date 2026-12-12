// Site domains are settings.manage, the same can() for a token and a session (ADR 0005).
// Confirm and fail stay operator-only for every principal. list_sites / create_site stay GUI-only.
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { openInstallDb, syncInstallFromSite } from '../server/services/multisite/phase1'
import { principalOnSite } from '../server/services/multisite/principal'
import { addMember, provisionSite } from '../server/services/multisite/sites'
import { setMultisite } from '../server/services/multisite/state'
import { SitePool } from '../server/services/site-pool'
import { SiteRuntime } from '../server/services/site-runtime'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { callOperation, code } from './agent-helpers'
import { singleSiteFixture, type SiteFixture } from './multisite/fixture'

const REASON = 'The owner asked to add this address.'

let f: SiteFixture
let install: ReturnType<typeof openInstallDb>
let pool: SitePool

beforeEach(() => {
  f = singleSiteFixture()
  install = f.install
  syncInstallFromSite(f.handle.sqlite, install)
  const legacy = new SiteRuntime(f.ctx.siteId, { root: f.dir, db: f.path, media: join(f.dir, 'media') }, f.handle, createDefaultRegistry())
  pool = new SitePool({ cap: 8, dataRoot: f.dir, migrations: loadMigrationsFromDir, install, legacy: () => legacy })
  setMultisite({ install, pool, dataRoot: f.dir, legacySiteId: f.ctx.siteId, rootDomain: 'skewstone.com' })
})
afterEach(() => {
  setMultisite(null)
  pool.closeAll()
  install.close()
  f.close()
})

function siteB() {
  const { siteId, slug } = provisionSite(install, pool, f.dir, { name: 'Harbour', slug: 'harbour', adminIdentityId: f.people.host.id, rootDomain: 'skewstone.com' })
  return pool.get({ id: siteId, slug, storageRef: 'v2', status: 'active' }).ctx()
}

function actor(siteId: string, id: string) {
  const found = principalOnSite(install, id, siteId)
  if (!found) throw new Error(`no actor for ${id}`)
  return found
}

describe('domain tools use settings.manage for a token and a session', () => {
  it('an admin token lists and adds; a publisher is forbidden on both surfaces; only an operator confirms', async () => {
    const b = siteB()
    addMember(install, pool, b.siteId, f.people.admin.id, 'admin')
    addMember(install, pool, b.siteId, f.people.publisher.id, 'publisher')
    const admin = actor(b.siteId, f.people.admin.id)
    const publisher = actor(b.siteId, f.people.publisher.id)
    const operator = actor(b.siteId, f.people.host.id)

    const adminAgent = authenticateAgent(b, createAgentToken(b, admin, { name: 'Admin domains', access: 'draft' }).secret, null)
    const pubAgent = authenticateAgent(b, createAgentToken(b, admin, { name: 'Publisher domains', access: 'draft', ownerUserId: f.people.publisher.id }).secret, null)
    const opAgent = authenticateAgent(b, createAgentToken(b, operator, { name: 'Operator domains', access: 'draft' }).secret, null)
    const denied = authenticateAgent(b, createAgentToken(b, admin, { name: 'No settings', access: 'draft', rules: [{ label: 'Hands off settings', actions: ['manage_settings'], result: 'deny' }] }).secret, null)

    const listed = callOperation(b, adminAgent, 'list_domains', {}) as { domains: { hostname: string }[] }
    expect(listed.domains.map((d) => d.hostname)).toEqual(['harbour.skewstone.com'])
    expect(await code(() => callOperation(b, pubAgent, 'list_domains', {}))).toBe('forbidden')
    expect(await code(() => invoke(b, guiPrincipal(publisher), 'list_domains', {}))).toBe('forbidden')
    expect(await code(() => callOperation(b, denied, 'list_domains', {}))).toBe('rule_denied')

    const added = callOperation(b, adminAgent, 'change_domain', { change: 'add', hostname: 'WWW.Harbour.example', reason: REASON }) as { domains: { id: string; hostname: string; kind: string; status: string }[] }
    const custom = added.domains.find((d) => d.kind === 'custom')!
    expect(custom).toMatchObject({ hostname: 'www.harbour.example', status: 'pending' })

    const viaGui = invoke(b, guiPrincipal(admin), 'change_domain', { change: 'add', hostname: 'harbour.example' }) as { domains: { hostname: string }[] }
    expect(viaGui.domains.some((d) => d.hostname === 'harbour.example')).toBe(true)
    expect(viaGui).not.toHaveProperty('site_content_notice')

    expect(await code(() => callOperation(b, pubAgent, 'change_domain', { change: 'add', hostname: 'nope.example', reason: REASON }))).toBe('forbidden')
    expect(await code(() => invoke(b, guiPrincipal(publisher), 'change_domain', { change: 'add', hostname: 'nope.example' }))).toBe('forbidden')
    expect(await code(() => callOperation(b, adminAgent, 'change_domain', { change: 'add', hostname: 'x.example', failReason: 'nope', reason: REASON }))).toBe('validation_failed')

    expect(await code(() => callOperation(b, adminAgent, 'change_domain', { change: 'confirm', id: custom.id, reason: REASON }))).toBe('forbidden')
    expect(await code(() => invoke(b, guiPrincipal(admin), 'change_domain', { change: 'confirm', id: custom.id }))).toBe('forbidden')

    const live = callOperation(b, opAgent, 'change_domain', { change: 'confirm', id: custom.id, reason: 'The owner asked to put this address live.' }) as { domains: { id: string; status: string; role: string }[] }
    expect(live.domains.find((d) => d.id === custom.id)).toMatchObject({ status: 'active', role: 'primary' })

    const failedId = (callOperation(b, adminAgent, 'change_domain', { change: 'add', hostname: 'pending.example', reason: REASON }) as { domains: { id: string; hostname: string }[] }).domains.find((d) => d.hostname === 'pending.example')!.id
    const failed = callOperation(b, opAgent, 'change_domain', { change: 'fail', id: failedId, fail_reason: 'DNS records not found', reason: 'The owner asked to mark it failed.' }) as { domains: { id: string; reason: string | null }[] }
    expect(failed.domains.find((d) => d.id === failedId)?.reason).toBe('DNS records not found')
    const guiFailedId = (invoke(b, guiPrincipal(admin), 'change_domain', { change: 'add', hostname: 'gui-pending.example' }) as { domains: { id: string; hostname: string }[] }).domains.find((d) => d.hostname === 'gui-pending.example')!.id
    const guiFailed = invoke(b, guiPrincipal(operator), 'change_domain', { change: 'fail', id: guiFailedId, reason: 'From the builder.' }) as { domains: { id: string; reason: string | null }[] }
    expect(guiFailed.domains.find((d) => d.id === guiFailedId)?.reason).toBe('From the builder.')
  })
})
