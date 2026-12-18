// Operator grants and invites work from any site, through the one install.db path.
import { afterEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { inviteAndNotify } from '../../server/services/site-admin'
import { setMultisite } from '../../server/services/multisite/state'
import { addMember, provisionSite } from '../../server/services/multisite/sites'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import { updateUser } from '../../server/services/users'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { singleSiteFixture, type SiteFixture } from './fixture'

let f: SiteFixture

afterEach(() => {
  setMultisite(null)
  f?.close()
})

function boot() {
  f = singleSiteFixture()
  const opened = new SiteRuntime(f.ctx.siteId, { db: f.path, media: f.dir + '/media', root: f.dir }, f.handle, createDefaultRegistry())
  const pool = new SitePool({ cap: 4, dataRoot: f.dir, migrations: loadMigrationsFromDir, install: f.install, opened: () => opened })
  setMultisite({ install: f.install, pool, dataRoot: f.dir, rootDomain: null })
  const made = provisionSite(f.install, pool, f.dir, { name: 'Harbour', slug: 'harbour', adminIdentityId: f.people.admin.id })
  const harbour = pool.get({ id: made.siteId, slug: made.slug, storageRef: 'v2', status: 'active' })
  return { harbour, pool }
}

describe('access from a site that is not the first', () => {
  it('lets an operator grant the operator flag, and refuses a non-operator', () => {
    const { harbour, pool } = boot()
    addMember(f.install, pool, harbour.siteId, f.people.designer.id, 'designer')
    addMember(f.install, pool, harbour.siteId, f.people.publisher.id, 'publisher')
    updateUser(harbour.ctx(), { id: f.people.host.id, role: 'none', isOperator: true }, f.people.designer.id, { isOperator: true })
    expect(f.install.prepare('SELECT platform_operator FROM identities WHERE id = ?').pluck().get(f.people.designer.id)).toBe(1)
    expect(() => updateUser(harbour.ctx(), { id: f.people.admin.id, role: 'admin', isOperator: false }, f.people.publisher.id, { isOperator: true })).toThrow(/operator/i)
    expect(f.install.prepare('SELECT platform_operator FROM identities WHERE id = ?').pluck().get(f.people.publisher.id)).toBe(0)
  })

  it('invites from either site into install.db, and returns the link when there is no mailer', () => {
    const { harbour } = boot()
    const prev = process.env.NODE_ENV
    const outbox = process.env.SITEBUILDER_MAIL_OUTBOX
    process.env.NODE_ENV = 'production'
    delete process.env.SITEBUILDER_MAIL_OUTBOX
    try {
      const fromHarbour = inviteAndNotify(harbour.ctx(), { id: f.people.admin.id, role: 'admin', isOperator: false }, { email: 'harbour@example.org', name: 'Harbour', role: 'designer' })
      const fromFirst = inviteAndNotify(f.ctx, { id: f.people.admin.id, role: 'admin', isOperator: false }, { email: 'first@example.org', name: 'First', role: 'publisher' })
      expect(fromHarbour.inviteUrl).toContain('/invite#token=')
      expect(fromFirst.inviteUrl).toContain('/invite#token=')
      const siteOf = (email: string) => f.install.prepare("SELECT t.site_id FROM auth_tokens t JOIN identities i ON i.id = t.identity_id WHERE i.email = ? AND t.purpose = 'invite'").pluck().get(email)
      expect(siteOf('harbour@example.org')).toBe(harbour.siteId)
      expect(siteOf('first@example.org')).toBe(f.ctx.siteId)
    } finally {
      process.env.NODE_ENV = prev
      if (outbox === undefined) delete process.env.SITEBUILDER_MAIL_OUTBOX
      else process.env.SITEBUILDER_MAIL_OUTBOX = outbox
    }
  })
})
