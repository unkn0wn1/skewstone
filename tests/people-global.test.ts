// PR 2: list_people cut-down, membership disable, last operator, invite sameness, pinned tokens.
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import type { ActingAs } from '../server/services/context'
import { AppError } from '../server/services/errors'
import { importClassicSite } from '../server/services/multisite/phase1'
import { addMember, provisionSite } from '../server/services/multisite/sites'
import { setMultisite } from '../server/services/multisite/state'
import { createInstallSession } from '../server/services/multisite/install-sessions'
import { inviteAndNotify } from '../server/services/site-admin'
import { SitePool } from '../server/services/site-pool'
import { SiteRuntime } from '../server/services/site-runtime'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { confirmTotp, startTotp } from '../server/services/two-factor'
import { totpCode } from '../server/services/totp'
import { callOperation, code } from './agent-helpers'
import { singleSiteFixture, type SiteFixture } from './multisite/fixture'

const REASON = 'The owner asked for this change.'

let f: SiteFixture
let pool: SitePool
let harbourId: string
const as = (id: string, role: ActingAs['role'], isOperator = false): ActingAs => ({ id, role, isOperator })
const hostAdmin = () => as(f.people.host.id, 'none', true)

beforeEach(() => {
  f = singleSiteFixture()
  importClassicSite(f.handle.sqlite, f.install)
  const legacy = new SiteRuntime(f.ctx.siteId, { root: f.dir, db: f.path, media: join(f.dir, 'media'), releases: join(f.dir, 'releases'), current: join(f.dir, 'current') } as never, f.handle, createDefaultRegistry())
  pool = new SitePool({ cap: 8, dataRoot: f.dir, migrations: loadMigrationsFromDir, install: f.install, opened: () => legacy })
  setMultisite({ install: f.install, pool, dataRoot: f.dir, rootDomain: 'example.org' })
  harbourId = provisionSite(f.install, pool, f.dir, { name: 'Harbour', slug: 'harbour', adminIdentityId: f.people.host.id, rootDomain: 'example.org' }).siteId
  addMember(f.install, pool, harbourId, f.people.designer.id, 'designer')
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

describe('get_person', () => {
  it('lets an operator read one person, and hides site B from the admin of A', () => {
    const host = as(f.people.host.id, 'none', true)
    const admin = as(f.people.admin.id, 'admin')
    const all = invoke(f.ctx, guiPrincipal(host), 'get_person', { identity_id: f.people.designer.id }) as { person: { id: string; memberships: { siteId: string }[] } }
    expect(all.person.id).toBe(f.people.designer.id)
    expect(all.person.memberships.some((m) => m.siteId === harbourId)).toBe(true)
    const cut = invoke(f.ctx, guiPrincipal(admin), 'get_person', { identity_id: f.people.designer.id }) as { person: { memberships: { siteId: string }[] } }
    expect(cut.person.memberships.some((m) => m.siteId === harbourId)).toBe(false)
    expect(cut.person.memberships.some((m) => m.siteId === f.ctx.siteId)).toBe(true)
  })

  it('hides a person the site admin cannot see, and cuts a pinned token', () => {
    const host = as(f.people.host.id, 'none', true)
    const admin = as(f.people.admin.id, 'admin')
    const harbourOnly = inviteAndNotify(f.ctx, host, { email: 'harbour-only-get@example.org', name: 'Harbour Only', role: 'designer', site_id: harbourId }) as { user: { id: string } }
    expect(err(() => invoke(f.ctx, guiPrincipal(admin), 'get_person', { identity_id: harbourOnly.user.id })).code).toBe('not_found')
    const made = createAgentToken(f.ctx, host, { name: 'Door only', access: 'draft', siteIds: [f.ctx.siteId] })
    const agent = authenticateAgent(f.ctx, made.secret, null)
    const got = callOperation(f.ctx, agent, 'get_person', { identity_id: f.people.designer.id }) as { person: { memberships: { siteId: string }[] } }
    expect(got.person.memberships.every((m) => m.siteId === f.ctx.siteId)).toBe(true)
  })

  it('lists a site the person is not on, and offers reset two-factor only when it is on', () => {
    const host = as(f.people.host.id, 'none', true)
    const publisher = invoke(f.ctx, guiPrincipal(host), 'get_person', { identity_id: f.people.publisher.id }) as {
      person: { totpEnabled: boolean; memberships: { siteId: string }[]; affordances: { resetTotp: boolean } }
      sites: { id: string }[]
    }
    expect(publisher.sites.some((site) => site.id === harbourId)).toBe(true)
    expect(publisher.person.memberships.some((row) => row.siteId === harbourId)).toBe(false)
    expect(publisher.person.totpEnabled).toBe(false)
    expect(publisher.person.affordances.resetTotp).toBe(false)

    vi.stubEnv('SITEBUILDER_SECRET_KEY', Buffer.alloc(32, 7).toString('base64'))
    const started = startTotp(f.ctx, f.people.publisher.id)
    confirmTotp(f.ctx, f.people.publisher.id, totpCode(started.secret, f.ctx.now()))
    const withTotp = invoke(f.ctx, guiPrincipal(host), 'get_person', { identity_id: f.people.publisher.id }) as {
      person: { totpEnabled: boolean; affordances: { resetTotp: boolean } }
    }
    expect(withTotp.person.totpEnabled).toBe(true)
    expect(withTotp.person.affordances.resetTotp).toBe(true)
    vi.unstubAllEnvs()
  })
})

describe('list_people', () => {
  it('lets an operator see both sites, and hides site B from the admin of A', () => {
    const host = as(f.people.host.id, 'none', true)
    const admin = as(f.people.admin.id, 'admin')
    const all = invoke(f.ctx, guiPrincipal(host), 'list_people', {}) as { people: { id: string; memberships: { siteId: string }[] }[] }
    expect(all.people.some((p) => p.memberships.some((m) => m.siteId === harbourId))).toBe(true)
    const cut = invoke(f.ctx, guiPrincipal(admin), 'list_people', {}) as { people: { id: string; memberships: { siteId: string }[] }[] }
    expect(cut.people.some((p) => p.memberships.some((m) => m.siteId === harbourId))).toBe(false)
    expect(cut.people.some((p) => p.id === f.people.designer.id)).toBe(true)
  })

  it('cuts an operator token with site_ids to that pin', () => {
    const host = as(f.people.host.id, 'none', true)
    const made = createAgentToken(f.ctx, host, { name: 'Door only', access: 'draft', siteIds: [f.ctx.siteId] })
    const agent = authenticateAgent(f.ctx, made.secret, null)
    const listed = callOperation(f.ctx, agent, 'list_people') as { people: { memberships: { siteId: string }[] }[] }
    expect(listed.people.every((p) => p.memberships.every((m) => m.siteId === f.ctx.siteId))).toBe(true)
  })
})

describe('site admin cut-down', () => {
  it('refuses a site admin changing their own role or granting above their own', async () => {
    const admin = as(f.people.admin.id, 'admin')
    expect(await code(() => invoke(f.ctx, guiPrincipal(admin), 'update_membership', { identity_id: admin.id, site_id: f.ctx.siteId, role: 'publisher', reason: REASON }))).toBe('invalid_state')
    const designer = as(f.people.designer.id, 'designer')
    expect(err(() => invoke(f.ctx, guiPrincipal(designer), 'update_membership', { identity_id: f.people.publisher.id, site_id: f.ctx.siteId, role: 'admin', reason: REASON })).code).toBe('forbidden')
  })

  it('refuses clearing or deactivating the last operator', async () => {
    const host = as(f.people.host.id, 'none', true)
    expect(err(() => invoke(f.ctx, guiPrincipal(host), 'update_membership', { identity_id: host.id, site_id: f.ctx.siteId, is_operator: false, role: 'admin', reason: REASON })).message).toMatch(/last operator/)
    expect(err(() => invoke(f.ctx, guiPrincipal(host), 'deactivate_account', { identity_id: host.id, reason: REASON })).code).toBe('invalid_state')
  })
})

describe('site disable and deactivate', () => {
  it('records who and when, refuses re-enable without the flag, and leaves a deactivated identity deactivated', () => {
    const admin = as(f.people.admin.id, 'admin')
    const host = as(f.people.host.id, 'none', true)
    invoke(f.ctx, guiPrincipal(admin), 'update_membership', { identity_id: f.people.publisher.id, site_id: f.ctx.siteId, status: 'removed', reason: REASON })
    const row = f.install.prepare('SELECT status, disabled_by AS disabledBy, disabled_at AS disabledAt FROM memberships WHERE identity_id = ? AND site_id = ?').get(f.people.publisher.id, f.ctx.siteId) as { status: string; disabledBy: string; disabledAt: string }
    expect(row.status).toBe('removed')
    expect(row.disabledBy).toBe(admin.id)
    expect(row.disabledAt).toBeTruthy()
    const refused = err(() => invoke(f.ctx, guiPrincipal(host), 'update_membership', { identity_id: f.people.publisher.id, site_id: f.ctx.siteId, status: 'active', reason: REASON }))
    expect(refused.code).toBe('invalid_state')
    expect(refused.message).toMatch(/override_site_disable/)
    invoke(f.ctx, guiPrincipal(host), 'deactivate_account', { identity_id: f.people.publisher.id, reason: REASON })
    invoke(f.ctx, guiPrincipal(host), 'update_membership', { identity_id: f.people.publisher.id, site_id: f.ctx.siteId, status: 'active', override_site_disable: true, reason: REASON })
    expect((f.install.prepare('SELECT status FROM identities WHERE id = ?').get(f.people.publisher.id) as { status: string }).status).toBe('deactivated')
  })
})

describe('invite sameness', () => {
  it('gives a site admin the same keys for a new email and an existing email, with no existing flag', () => {
    const admin = as(f.people.admin.id, 'admin')
    const fresh = inviteAndNotify(f.ctx, admin, { email: 'new-person@example.org', name: 'New', role: 'publisher' }) as Record<string, unknown>
    const harbourOnly = inviteAndNotify(f.ctx, hostAdmin(), { email: 'harbour-only@example.org', name: 'Harbour', role: 'designer', site_id: harbourId }) as { user: { id: string } }
    const known = inviteAndNotify(f.ctx, admin, { email: 'harbour-only@example.org', name: 'Harbour', role: 'publisher' }) as Record<string, unknown>
    void harbourOnly
    expect(Object.keys(fresh).sort()).toEqual(Object.keys(known).sort())
    expect(fresh).not.toHaveProperty('existing')
    expect(known).not.toHaveProperty('existing')
    const gone = inviteAndNotify(f.ctx, admin, { email: f.people.gone.email, name: 'Old', role: 'publisher' }) as Record<string, unknown>
    expect(Object.keys(gone).sort()).toEqual(Object.keys(fresh).sort())
    expect(JSON.stringify(gone)).not.toMatch(/deactivated/)
  })
})

describe('pinned token writes', () => {
  it('refuses deactivate, the operator flag, and a membership on a site outside the pin', async () => {
    const host = as(f.people.host.id, 'none', true)
    const made = createAgentToken(f.ctx, host, { name: 'Door only', access: 'draft', siteIds: [f.ctx.siteId] })
    const agent = authenticateAgent(f.ctx, made.secret, null)
    expect(await code(() => callOperation(f.ctx, agent, 'deactivate_account', { identity_id: f.people.publisher.id, reason: REASON }))).toBe('forbidden')
    expect(await code(() => callOperation(f.ctx, agent, 'update_membership', { identity_id: f.people.publisher.id, site_id: f.ctx.siteId, is_operator: true, reason: REASON }))).toBe('forbidden')
    expect(await code(() => callOperation(f.ctx, agent, 'update_membership', { identity_id: f.people.designer.id, site_id: harbourId, role: 'publisher', reason: REASON }))).toBe('forbidden')
  })

  it('resets two-factor only for someone wholly inside the pin', async () => {
    const host = as(f.people.host.id, 'none', true)
    const made = createAgentToken(f.ctx, host, { name: 'Door only', access: 'draft', siteIds: [f.ctx.siteId] })
    const agent = authenticateAgent(f.ctx, made.secret, null)
    expect(await code(() => callOperation(f.ctx, agent, 'reset_user_totp', { user_id: f.people.designer.id, reason: REASON }))).toBe('forbidden')
    expect(callOperation(f.ctx, agent, 'reset_user_totp', { user_id: f.people.publisher.id, reason: REASON })).toMatchObject({ ok: true })
  })
})

describe('two-factor and deactivate', () => {
  it('refuses a site admin resetting two-factor when the person has another site', async () => {
    const admin = as(f.people.admin.id, 'admin')
    expect(await code(() => invoke(f.ctx, guiPrincipal(admin), 'reset_user_totp', { user_id: f.people.designer.id, reason: REASON }))).toBe('forbidden')
  })

  it('ends sessions and pauses tokens, and reactivate leaves the tokens paused', () => {
    const host = as(f.people.host.id, 'none', true)
    const made = createAgentToken(f.ctx, as(f.people.publisher.id, 'publisher'), { name: 'Kate', access: 'draft' })
    createInstallSession(f.install, f.people.publisher.id)
    invoke(f.ctx, guiPrincipal(host), 'deactivate_account', { identity_id: f.people.publisher.id, reason: REASON })
    expect((f.install.prepare('SELECT status FROM identities WHERE id = ?').get(f.people.publisher.id) as { status: string }).status).toBe('deactivated')
    expect((f.install.prepare('SELECT status FROM agent_tokens WHERE id = ?').get(made.token.id) as { status: string }).status).toBe('paused')
    expect((f.install.prepare('SELECT COUNT(*) AS n FROM sessions WHERE identity_id = ?').get(f.people.publisher.id) as { n: number }).n).toBe(0)
    invoke(f.ctx, guiPrincipal(host), 'reactivate_account', { identity_id: f.people.publisher.id, reason: REASON })
    expect((f.install.prepare('SELECT status FROM identities WHERE id = ?').get(f.people.publisher.id) as { status: string }).status).toBe('active')
    expect((f.install.prepare('SELECT status FROM agent_tokens WHERE id = ?').get(made.token.id) as { status: string }).status).toBe('paused')
  })
})

describe('app connection mint', () => {
  it('still refuses create_token for an app connection', async () => {
    const { refuseAppConnectionMint } = await import('../server/services/oauth/token-rules')
    expect(() => refuseAppConnectionMint({ kind: 'oauth' })).toThrow(/cannot make or rotate tokens/)
  })
})
