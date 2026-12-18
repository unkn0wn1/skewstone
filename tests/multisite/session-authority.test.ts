// install.db is the authority for passwords and sessions (ADR 0035 step 3). The one-time copy inserts site-file
// sessions and does not delete an install session the site file lacks. A later boot leaves both alone.
import { describe, expect, it } from 'vitest'
import { acceptInvite, createUser, hashPassword, sha256 } from '../../server/services/auth'
import { findPerson } from '../../server/services/sign-in'
import { createInstallSession, installSessionIdentity } from '../../server/services/multisite/install-sessions'
import { adoptSessionAuthority, syncInstallFromSite } from '../../server/services/multisite/phase1'
import { PASSWORD, singleSiteFixture, type SiteFixture } from './fixture'

const NOW = () => new Date('2026-12-02T10:00:00Z')

function boot(f: SiteFixture) {
  const adopted = adoptSessionAuthority(f.handle.sqlite, f.install, NOW)
  syncInstallFromSite(f.handle.sqlite, f.install, { now: NOW })
  return adopted
}

describe('install.db is the session and password authority', () => {
  it('accepts a site-file session after the copy and again on a second boot, and keeps an install-only session', () => {
    const f = singleSiteFixture()
    try {
      const raw = 'site-file-only-session-token-value'
      const id = sha256(raw)
      const at = '2026-12-02T10:00:00.000Z'
      const exp = '2026-12-16T10:00:00.000Z'
      f.handle.sqlite.prepare('INSERT INTO sessions (id, site_id, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, f.ctx.siteId, f.people.designer.id, at, at, exp)
      const installOnly = createInstallSession(f.install, f.people.admin.id, NOW())
      expect(f.install.prepare('SELECT 1 FROM sessions WHERE id = ?').get(id)).toBeUndefined()

      const first = boot(f)
      expect(first.copied).toBe(true)
      expect(installSessionIdentity(f.install, raw, NOW())?.id).toBe(f.people.designer.id)
      expect(installSessionIdentity(f.install, installOnly.token, NOW())?.id).toBe(f.people.admin.id)
      // The site file still has the hash, so a rollback image can find it.
      expect(f.handle.sqlite.prepare('SELECT 1 FROM sessions WHERE id = ?').get(sha256(f.sessionToken))).toBeTruthy()

      const second = boot(f)
      expect(second.copied).toBe(false)
      expect(installSessionIdentity(f.install, raw, NOW())?.id).toBe(f.people.designer.id)
      expect(installSessionIdentity(f.install, installOnly.token, NOW())?.id).toBe(f.people.admin.id)
      expect(f.install.prepare("SELECT value FROM install_settings WHERE key = 'sessions_authority'").pluck().get()).toBe('install')
    } finally {
      f.close()
    }
  })

  it('keeps a password changed in install.db across a boot that used to copy the site file over it', () => {
    const f = singleSiteFixture()
    try {
      const next = hashPassword('a-different-long-password')
      f.install.prepare('UPDATE identities SET password_hash = ? WHERE id = ?').run(next, f.people.designer.id)
      boot(f)
      boot(f)
      expect(f.install.prepare('SELECT password_hash FROM identities WHERE id = ?').pluck().get(f.people.designer.id)).toBe(next)
      expect(findPerson(f.ctx, 'asha@example.org', 'a-different-long-password')?.id).toBe(f.people.designer.id)
      expect(findPerson(f.ctx, 'asha@example.org', PASSWORD)).toBeNull()
    } finally {
      f.close()
    }
  })

  it('accepts a site #1 invite onto identities.password_hash without the site-file column', () => {
    const f = singleSiteFixture()
    try {
      const { inviteToken, user } = createUser(f.ctx, { email: 'guest@example.org', name: 'Guest', role: 'publisher' })
      acceptInvite(f.ctx, inviteToken!, 'Guest Person', 'a-brand-new-long-password')
      const hash = f.install.prepare('SELECT password_hash FROM identities WHERE id = ?').pluck().get(user.id) as string
      expect(hash?.startsWith('scrypt$')).toBe(true)
      f.handle.sqlite.prepare('UPDATE users SET password_hash = NULL WHERE id = ?').run(user.id)
      expect(findPerson(f.ctx, 'guest@example.org', 'a-brand-new-long-password')?.name).toBe('Guest Person')
    } finally {
      f.close()
    }
  })

  it('does not flip a v2 site row back to legacy', () => {
    const f = singleSiteFixture()
    try {
      f.install.prepare("UPDATE sites SET storage_ref = 'v2' WHERE id = ?").run(f.ctx.siteId)
      syncInstallFromSite(f.handle.sqlite, f.install, { now: NOW })
      expect(f.install.prepare('SELECT storage_ref FROM sites WHERE id = ?').pluck().get(f.ctx.siteId)).toBe('v2')
    } finally {
      f.close()
    }
  })
})
