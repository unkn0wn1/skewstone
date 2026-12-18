// Operator-only actions. An operator holds each one; a non-operator does not, and the old refusals stay.
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { AppError } from '../server/services/errors'
import { changeSiteDomain } from '../server/services/multisite/domain-admin'
import { openInstallDb, syncInstallFromSite } from '../server/services/multisite/phase1'
import { createSiteAs } from '../server/services/multisite/site-admin'
import { provisionSite } from '../server/services/multisite/sites'
import { setMultisite } from '../server/services/multisite/state'
import { SitePool } from '../server/services/site-pool'
import { SiteRuntime } from '../server/services/site-runtime'
import { inviteUser } from '../server/services/users'
import { accessOf } from '../server/services/people-access'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { can, type Action } from '../shared/roles'
import { setup } from './helpers'
import { singleSiteFixture, type SiteFixture } from './multisite/fixture'

const OPERATOR_ONLY = ['site.create', 'domain.confirm', 'plugin.approve', 'operator.manage'] as const satisfies readonly Action[]

const admin = { id: 'usr_admin', role: 'admin' as const, isOperator: false }
const operator = { id: 'usr_op', role: 'none' as const, isOperator: true }

function refusal(run: () => unknown): AppError {
  try {
    run()
  } catch (error) {
    if (error instanceof AppError) return error
    throw error
  }
  throw new Error('expected a refusal')
}

describe('operator-only actions', () => {
  it('an operator holds each one, and an admin, editor, publisher or person with no role does not', () => {
    for (const action of OPERATOR_ONLY) {
      expect(can({ role: 'none', isOperator: true }, action), action).toBe(true)
      for (const role of ['admin', 'designer', 'publisher', 'none'] as const) {
        expect(can({ role, isOperator: false }, action), `${role} ${action}`).toBe(false)
      }
    }
  })
})

describe('the same people are still allowed', () => {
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

  it('a non-operator admin cannot create a site, and an operator can', () => {
    const denied = refusal(() => createSiteAs(admin, { name: 'Lighthouse' }))
    expect(denied).toMatchObject({ code: 'forbidden', status: 403, message: 'Only a platform operator can create sites.' })
    const host = { id: f.people.host.id, role: 'none' as const, isOperator: true }
    const created = createSiteAs(host, { name: 'Lighthouse', slug: 'lighthouse' })
    if (created instanceof Promise) throw new Error('an empty site is created at once')
    expect(created.slug).toBe('lighthouse')
  })

  it('a non-operator admin cannot confirm or fail an address, and an operator can', () => {
    const b = siteB()
    const confirmId = changeSiteDomain(b, admin, 'add', { hostname: 'www.harbour.example' }).domains.find((d) => d.kind === 'custom')!.id
    const confirmDenied = refusal(() => changeSiteDomain(b, admin, 'confirm', { id: confirmId }))
    expect(confirmDenied).toMatchObject({ code: 'forbidden', status: 403, message: 'Only a platform operator can put an address live or mark it failed.' })
    expect(changeSiteDomain(b, operator, 'confirm', { id: confirmId }).domains.find((d) => d.id === confirmId)?.status).toBe('active')

    const failId = changeSiteDomain(b, admin, 'add', { hostname: 'pending.example' }).domains.find((d) => d.hostname === 'pending.example')!.id
    const failDenied = refusal(() => changeSiteDomain(b, admin, 'fail', { id: failId, reason: 'DNS records not found' }))
    expect(failDenied).toMatchObject({ code: 'forbidden', status: 403, message: 'Only a platform operator can put an address live or mark it failed.' })
    expect(changeSiteDomain(b, operator, 'fail', { id: failId, reason: 'DNS records not found' }).domains.find((d) => d.id === failId)?.status).toBe('failed')
  })
})

describe('inviting an operator', () => {
  it('a non-operator admin is forbidden, with the same message, and an operator can', () => {
    const s = setup()
    const denied = refusal(() => inviteUser(s.ctx, s.admin, { email: 'new@example.org', name: 'New', role: 'designer', isOperator: true }))
    expect(denied).toMatchObject({ code: 'forbidden', status: 403, message: 'Only an operator can make someone an operator.' })
    const { user } = inviteUser(s.ctx, { ...s.admin, isOperator: true }, { email: 'host@example.org', name: 'Host', role: 'none', isOperator: true })
    expect(accessOf(s.ctx, user.id)).toMatchObject({ role: 'none', isOperator: true })
  })
})
