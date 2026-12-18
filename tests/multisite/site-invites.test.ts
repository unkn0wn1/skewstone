// Multisite: inviting brand-new people (and existing ones) onto a site other than #1, from that site's Users screen.
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { checkInstallLogin } from '../../server/services/multisite/install-sessions'
import { acceptSiteInvite } from '../../server/services/multisite/invites'
import { linkInstall } from '../../server/services/install-db'
import { openInstallDb, importClassicSite } from '../../server/services/multisite/phase1'
import { principalOnSite } from '../../server/services/multisite/principal'
import { provisionSite } from '../../server/services/multisite/sites'
import { setMultisite } from '../../server/services/multisite/state'
import { inviteAndNotify } from '../../server/services/site-admin'
import { updateUser } from '../../server/services/users'
import { createInstallSession, installSessionIdentity } from '../../server/services/multisite/install-sessions'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import { setDbHandle } from '../../server/utils/state'
import { users } from '../../server/db/schema'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { PASSWORD, singleSiteFixture, type SiteFixture } from './fixture'

const ORIGIN = 'https://builder.example'
let f: SiteFixture
let install: ReturnType<typeof openInstallDb>
let pool: SitePool
const env = { ...process.env }

beforeEach(() => {
  f = singleSiteFixture()
  install = f.install
  importClassicSite(f.handle.sqlite, install)
  Object.assign(process.env, { SITEBUILDER_INSTALL_DB: join(f.dir, 'install.db'), SITEBUILDER_ROLES_FROM_INSTALL: '1', SITEBUILDER_MULTISITE: '1', SITEBUILDER_ORIGIN: ORIGIN, NODE_ENV: 'production' })
  delete process.env.SITEBUILDER_MAIL_OUTBOX
  setDbHandle(f.handle, f.path)
  const legacy = new SiteRuntime(f.ctx.siteId, { root: f.dir, db: f.path, media: join(f.dir, 'media') }, f.handle, createDefaultRegistry())
  pool = new SitePool({ cap: 8, dataRoot: f.dir, migrations: loadMigrationsFromDir, install, opened: () => legacy })
  setMultisite({ install, pool, dataRoot: f.dir, rootDomain: 'skewstone.com' })
})

afterEach(() => {
  setMultisite(null)
  install.close()
  f.close()
  process.env = { ...env }
})

function siteB() {
  const { siteId, slug } = provisionSite(install, pool, f.dir, { name: 'Harbour', slug: 'harbour', adminIdentityId: f.people.host.id, rootDomain: 'skewstone.com' })
  const ctx = pool.get({ id: siteId, slug, storageRef: 'v2', status: 'active' }).ctx()
  const admin = principalOnSite(install, f.people.host.id, siteId)!
  return { siteId, ctx, admin }
}

describe('inviting people onto another site', () => {
  it('a brand-new person gets an account and a role on that site only, then sets a password with the link', () => {
    const b = siteB()
    const r = inviteAndNotify(b.ctx, b.admin, { email: 'Sarah@Example.org', name: 'Sarah', role: 'designer' }) as { user: { id: string; status: string }; existing: boolean; inviteUrl?: string }
    expect(r.existing).toBe(false)
    expect(r.user.status).toBe('invited')
    expect(r.inviteUrl).toMatch(new RegExp(`^${ORIGIN}/invite#token=[\\w-]{20,}$`))
    expect(b.ctx.db.select().from(users).all().find((u) => u.id === r.user.id)?.status).toBe('invited')
    expect(principalOnSite(install, r.user.id, f.ctx.siteId)).toBeNull()
    expect(checkInstallLogin(install, 'sarah@example.org', PASSWORD)).toBeNull()

    const token = r.inviteUrl!.split('#token=')[1]!
    expect(() => acceptSiteInvite(install, token, 'Sarah K', 'short')).toThrow(/12 characters/)
    expect(acceptSiteInvite(install, token, 'Sarah K', PASSWORD)?.name).toBe('Sarah K')
    expect(checkInstallLogin(install, 'sarah@example.org', PASSWORD)?.id).toBe(r.user.id)
    expect(principalOnSite(install, r.user.id, b.siteId)?.role).toBe('designer')
    expect(() => acceptSiteInvite(install, token, 'Again', PASSWORD)).toThrow(/expired or was already used/)
    expect(acceptSiteInvite(install, 'not-a-real-token-at-all', 'X', PASSWORD)).toBeNull()
  })

  it('an invite on the first site uses the same install.db link as any other site', () => {
    const actor = { id: f.people.admin.id, role: 'admin' as const, isOperator: true }
    const r = inviteAndNotify(f.ctx, actor, { email: 'pat@example.org', name: 'Pat', role: 'publisher' }) as { user: { id: string }; inviteUrl?: string }
    const token = r.inviteUrl!.split('#token=')[1]!
    expect(acceptSiteInvite(install, token, 'Pat K', PASSWORD, f.ctx.now())?.id).toBe(r.user.id)
    expect(principalOnSite(install, r.user.id, f.ctx.siteId)?.role).toBe('publisher')
    expect(checkInstallLogin(install, 'pat@example.org', PASSWORD)?.id).toBe(r.user.id)
    expect(() => acceptSiteInvite(install, token, 'Again', PASSWORD, f.ctx.now())).toThrow(/expired or was already used/)
  })

  it('someone with an account is just given a role there; their password and site #1 role stay', () => {
    const b = siteB()
    const r = inviteAndNotify(b.ctx, b.admin, { email: f.people.designer.email, name: 'ignored', role: 'publisher' }) as { existing: boolean; inviteUrl?: string }
    expect(r.existing).toBe(true)
    expect(r.inviteUrl).toBeUndefined()
    expect(principalOnSite(install, f.people.designer.id, b.siteId)?.role).toBe('publisher')
    expect(principalOnSite(install, f.people.designer.id, f.ctx.siteId)?.role).toBe('designer')
    expect(checkInstallLogin(install, f.people.designer.email, PASSWORD)?.id).toBe(f.people.designer.id)
    expect(() => inviteAndNotify(b.ctx, b.admin, { email: f.people.designer.email, name: 'x', role: 'designer' })).toThrow(/already a user/)
  })

  it('needs users.manage on that site, and an operator grant from it uses the same path', () => {
    const b = siteB()
    const r = inviteAndNotify(b.ctx, b.admin, { email: 'new@example.org', name: 'New', role: 'designer' }) as { user: { id: string } }
    const editorOnB = { id: r.user.id, role: 'designer' as const, isOperator: false }
    expect(() => inviteAndNotify(b.ctx, editorOnB, { email: 'x@example.org', name: 'X', role: 'designer' })).toThrow()
    expect(() => inviteAndNotify(b.ctx, b.admin, { email: 'op@example.org', name: 'Op', role: 'designer', isOperator: true })).toThrow(/role none/)
    const granted = inviteAndNotify(b.ctx, b.admin, { email: 'op@example.org', name: 'Op', role: 'none', isOperator: true }) as { user: { id: string } }
    expect(install.prepare('SELECT platform_operator FROM identities WHERE id = ?').get(granted.user.id)).toEqual({ platform_operator: 1 })
    importClassicSite(f.handle.sqlite, install)
    expect(install.prepare('SELECT role FROM memberships WHERE identity_id = ? AND site_id = ?').get(r.user.id, b.siteId)).toEqual({ role: 'designer' })
  })

  it('role changes and deactivation on that site change real access there only', () => {
    const b = siteB()
    inviteAndNotify(b.ctx, b.admin, { email: f.people.designer.email, name: 'x', role: 'designer' })
    const id = f.people.designer.id
    const session = createInstallSession(install, id).token
    updateUser(b.ctx, b.admin, id, { role: 'publisher' })
    expect(principalOnSite(install, id, b.siteId)?.role).toBe('publisher')
    expect(principalOnSite(install, id, f.ctx.siteId)?.role).toBe('designer')
    updateUser(b.ctx, b.admin, id, { status: 'deactivated' })
    expect(principalOnSite(install, id, b.siteId)).toBeNull()
    expect(principalOnSite(install, id, f.ctx.siteId)?.role).toBe('designer')
    expect(installSessionIdentity(install, session)?.id).toBe(id)
    updateUser(b.ctx, b.admin, id, { status: 'active' })
    expect(principalOnSite(install, id, b.siteId)?.role).toBe('publisher')
    updateUser(b.ctx, b.admin, id, { isOperator: true })
    expect(install.prepare('SELECT platform_operator FROM identities WHERE id = ?').get(id)).toEqual({ platform_operator: 1 })
    const plain = { id: b.admin.id, role: 'admin' as const, isOperator: false }
    expect(() => updateUser(b.ctx, plain, id, { isOperator: false })).toThrow(/operator/)
  })
})
