// The signed-in /auth/me body: the person on this site, and the site they are on.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { ACTION_NAMES, can } from '../shared/roles'
import { sites, users } from '../server/db/schema'
import { authMe } from '../server/services/auth-me'
import { identitySession } from '../server/services/multisite/identity-session'
import { writeAccess } from '../server/services/people-access'
import { setup } from './helpers'

describe('authMe', () => {
  it('returns the person, their access, and this site', () => {
    const s = setup()
    writeAccess(s.ctx, s.editor.id, { isOperator: true })
    s.ctx.db.update(sites).set({ primaryDomain: 'charity.example' }).where(eq(sites.id, s.ctx.siteId)).run()
    const actor = { ...s.editor, isOperator: false }
    const body = authMe(s.ctx, actor, 'charity.example')
    expect(body.user).toEqual({ id: s.editor.id, name: 'asha', email: 'asha@example.org', role: 'designer', isOperator: true })
    expect(body.site).toEqual({ name: 'Test charity', primaryDomain: 'charity.example' })
    expect(body.sites).toBeUndefined()
    expect(body.landing).toBeUndefined()
    expect(body.capabilities).toEqual(ACTION_NAMES.filter((action) => can(actor, action)))
  })

  it('falls back when install.db has no identity and the site row is missing', () => {
    const s = setup()
    const id = 'user_00000000000000000000000099'
    s.ctx.db.insert(users).values({ id, siteId: s.ctx.siteId, email: 'ghost@example.org', name: 'Ghost', status: 'active', passwordHash: null, totp: null, createdAt: s.clock.now().toISOString(), lastLoginAt: null }).run()
    s.sqlite.pragma('foreign_keys = OFF')
    s.sqlite.prepare('DELETE FROM sites').run()
    const actor = { id, role: 'admin' as const, isOperator: true }
    const body = authMe(s.ctx, actor, 'charity.example')
    expect(body.user).toEqual({ id, name: 'Ghost', email: 'ghost@example.org', role: 'none', isOperator: false })
    expect(body.site).toEqual({ name: 'Site', primaryDomain: null })
    expect(body.capabilities).toEqual(ACTION_NAMES.filter((action) => can(actor, action)))
  })

  it('holds nothing when the person has no role on the site', () => {
    const body = identitySession({ id: 'id_1', name: 'Pat', email: 'pat@example.org' }, 'charity.example')
    expect(body.user).toEqual({ id: 'id_1', name: 'Pat', email: 'pat@example.org', role: 'none', isOperator: false })
    expect(body.capabilities).toEqual([])
  })
})
