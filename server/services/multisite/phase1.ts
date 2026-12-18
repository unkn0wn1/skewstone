// Multisite phase 1 (ADR 0021, docs/multisite-scoping.md): copy today's single site into install.db.
//
// The site file is only read. Its row becomes site #1, and its primary domain becomes the active primary domain.
// An identity that already exists is left alone. A site row that is already v2 stays v2. Sessions and unused
// invite or reset tokens move once, in adoptSessionAuthority, while the site file still has those tables.
import { domainToASCII } from 'node:url'
import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'
import { roleFromStored } from '../../../shared/roles'
import { INSTALL_MIGRATIONS } from '../../db/install-migrations'
import { runMigrations } from '../../db/migrate'

type Row = Record<string, string | number | null>

export interface Phase1Result {
  siteId: string
  /** Rows inserted, updated or removed per install.db table. All zero when nothing in the site file changed. */
  changed: Record<'identities' | 'memberships' | 'sites' | 'domains' | 'sessions' | 'auth_tokens' | 'schema_versions', number>
  /** Things copied with a caveat, for the operator to read (for example a primary domain that is not a hostname). */
  notes: string[]
}

/** Open (creating if needed) install.db and bring its schema up to date. */
export function openInstallDb(path: string): Database.Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  runMigrations(db, INSTALL_MIGRATIONS)
  return db
}

/** Lowercase, no trailing dot, no port, punycode for unicode. Null for IP literals, single labels and non-hostnames. */
export function normaliseHostname(value: string): string | null {
  let host = value.trim().toLowerCase()
  if (!host || host.includes('/') || host.includes(' ') || host.startsWith('[')) return null
  host = host.replace(/:\d+$/, '').replace(/\.$/, '')
  if (isIP(host)) return null
  const ascii = domainToASCII(host)
  if (!ascii || !ascii.includes('.')) return null
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(ascii)) return null
  if (ascii.split('.').some((label) => !label || label.length > 63 || label.startsWith('-') || label.endsWith('-'))) return null
  return ascii
}

/** A site slug from its name: lowercase words joined by hyphens, never empty. */
export function siteSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '')
  return slug || 'site'
}

const MEMBERSHIP_STATUS: Record<string, string> = { invited: 'invited', active: 'active', deactivated: 'removed' }

/** Insert the row, or update it when any column differs. Returns 1 when something was written. */
function upsert(db: Database.Database, table: string, keys: string[], row: Record<string, unknown>, keepOnUpdate: string[] = []): number {
  const where = keys.map((k) => `"${k}" = @${k}`).join(' AND ')
  const existing = db.prepare(`SELECT * FROM "${table}" WHERE ${where}`).get(row) as Record<string, unknown> | undefined
  const cols = Object.keys(row)
  if (!existing) {
    db.prepare(`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(row)
    return 1
  }
  const differ = cols.filter((c) => !keys.includes(c) && !keepOnUpdate.includes(c) && existing[c] !== row[c])
  if (!differ.length) return 0
  db.prepare(`UPDATE "${table}" SET ${differ.map((c) => `"${c}" = @${c}`).join(', ')} WHERE ${where}`).run(row)
  return 1
}

/** Remove rows matching `scope` whose key is not in `keep`. Returns the number removed. */
function prune(db: Database.Database, table: string, key: string, keep: Set<string>, scope = '1 = 1', args: unknown[] = []): number {
  const present = (db.prepare(`SELECT "${key}" AS k FROM "${table}" WHERE ${scope}`).all(...args) as { k: string }[]).map((r) => r.k)
  const gone = present.filter((k) => !keep.has(k))
  const del = db.prepare(`DELETE FROM "${table}" WHERE "${key}" = ?`)
  for (const k of gone) del.run(k)
  return gone.length
}

/** A memory database or a read-only handle has nothing to truncate. */
function checkpoint(db: Database.Database): void {
  try {
    db.pragma('wal_checkpoint(TRUNCATE)')
  } catch {
    // Leave the handle as it is.
  }
}

export interface SessionAuthorityResult {
  /** True when this call wrote `sessions_authority`. Later calls see the key and do nothing. */
  copied: boolean
  sessions: number
  authTokens: number
}

/**
 * One-time copy of site-file sessions and unused invite or reset tokens into install.db.
 * Insert or ignore. Does not delete install rows the site file lacks. Writes `install_settings.sessions_authority`
 * once the copy is done. A site file with no site yet (before setup) returns without writing the key.
 * A person in the site file with no identity and no role column stops the copy: there is no role to give them.
 */
export function adoptSessionAuthority(site: Database.Database, install: Database.Database, now: () => Date = () => new Date()): SessionAuthorityResult {
  const key = install.prepare("SELECT value FROM install_settings WHERE key = 'sessions_authority'").pluck().get() as string | undefined
  if (key === 'install') return { copied: false, sessions: 0, authTokens: 0 }
  const count = (site.prepare('SELECT count(*) AS n FROM sites').get() as { n: number }).n
  if (count !== 1) return { copied: false, sessions: 0, authTokens: 0 }
  checkpoint(site)
  checkpoint(install)
  const siteId = String((site.prepare('SELECT id FROM sites ORDER BY created_at, id').get() as { id: string }).id)
  const userCols = new Set((site.prepare("SELECT name FROM pragma_table_info('users')").all() as { name: string }[]).map((c) => c.name))
  const hasRoles = userCols.has('role') && userCols.has('is_operator')
  const users = site.prepare('SELECT id, email FROM users WHERE site_id = ? ORDER BY created_at, id').all(siteId) as Row[]
  const known = new Set((install.prepare('SELECT id FROM identities').all() as { id: string }[]).map((r) => r.id))
  const missing = users.filter((u) => !known.has(String(u.id)))
  const hasSessions = !!site.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()
  const hasTokens = !!site.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auth_tokens'").get()
  const sessions = hasSessions
    ? (site.prepare('SELECT s.id, s.user_id, s.created_at, s.last_seen_at, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.site_id = ? ORDER BY s.id').all(siteId) as Row[])
    : []
  const tokens = hasTokens
    ? (site.prepare('SELECT id, user_id, purpose, created_at, expires_at, used_at FROM auth_tokens WHERE site_id = ? AND used_at IS NULL ORDER BY id').all(siteId) as Row[])
    : []
  // Tokens reference sites(id). The row is written by importClassicSite, which may not have run yet.
  const siteReady = !!install.prepare('SELECT 1 FROM sites WHERE id = ?').get(siteId)
  const copied = install.transaction(() => {
    const insSession = install.prepare('INSERT OR IGNORE INTO sessions (id, identity_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    let sessionCount = 0
    for (const x of sessions) {
      if (!known.has(String(x.user_id))) continue
      sessionCount += insSession.run(x.id, x.user_id, x.created_at, x.last_seen_at, x.expires_at).changes
    }
    let tokenCount = 0
    if (siteReady) {
      const insToken = install.prepare('INSERT OR IGNORE INTO auth_tokens (id, identity_id, site_id, purpose, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      for (const x of tokens) {
        if (!known.has(String(x.user_id))) continue
        tokenCount += insToken.run(x.id, x.user_id, siteId, x.purpose, x.created_at, x.expires_at, x.used_at).changes
      }
    }
    return { sessionCount, tokenCount }
  })()
  if (!siteReady) return { copied: false, sessions: copied.sessionCount, authTokens: 0 }
  if (missing.length && !hasRoles) {
    const emails = missing.map((u) => String(u.email)).join(', ')
    throw new Error(`Site file has people install.db does not know (${emails}), and the role column is gone, so no membership was copied. Not marking install.db the session authority.`)
  }
  if (missing.length && hasRoles) {
    // The role column still exists (a file that has not run migration 0013). importClassicSite inserts those
    // identities. Leave the key unset so the next start copies their sessions after that insert.
    return { copied: false, sessions: copied.sessionCount, authTokens: copied.tokenCount }
  }
  install.prepare("INSERT INTO install_settings (key, value, updated_at) VALUES ('sessions_authority', 'install', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run(now().toISOString())
  return { copied: true, sessions: copied.sessionCount, authTokens: copied.tokenCount }
}

/**
 * Copy a classic site file into install.db once: the site row if install.db has never seen it, and any person it
 * has never seen. Idempotent. Does not change `storage_ref` on a row that already exists, so a moved site stays v2.
 * Boot does not call this. The migration that drops the old columns does, and so does opening a classic file by hand.
 * Throws, writing nothing, when the site file has no site or more than one, or when two people would share an email.
 * An identity that already exists is not updated.
 */
export function importClassicSite(site: Database.Database, install: Database.Database, opts: { now?: () => Date; skipSessions?: boolean } = {}): Phase1Result {
  // Access (role and operator flag) lives in install.db. The site file's copy, while it still has one, is read only
  // for people install.db has never seen, so a re-run never undoes a change made in install.db.
  const userCols = new Set((site.prepare("SELECT name FROM pragma_table_info('users')").all() as { name: string }[]).map((c) => c.name))
  const hasRoles = userCols.has('role') && userCols.has('is_operator')
  const hasPassword = userCols.has('password_hash')
  const hasLastLogin = userCols.has('last_login_at')
  const hasTotp = userCols.has('totp')
  const now = (opts.now ?? (() => new Date()))().toISOString()
  const siteRows = site.prepare('SELECT id, name, primary_domain, created_at FROM sites ORDER BY created_at, id').all() as Row[]
  if (siteRows.length !== 1) throw new Error(`Expected exactly one site in the site database, found ${siteRows.length}.`)
  const s = siteRows[0]!
  const siteId = String(s.id)
  const userSelect = ['id', 'email', 'name', ...(hasRoles ? ['role', 'is_operator'] : []), 'status', 'created_at', ...(hasPassword ? ['password_hash'] : []), ...(hasLastLogin ? ['last_login_at'] : []), ...(hasTotp ? ['totp'] : [])]
  const users = site.prepare(`SELECT ${userSelect.join(', ')} FROM users WHERE site_id = ? ORDER BY created_at, id`).all(siteId) as Row[]
  const migrations = site.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__migrations'").get()
    ? (site.prepare('SELECT name FROM __migrations ORDER BY name DESC LIMIT 1').get() as { name: string } | undefined)?.name ?? null
    : null

  const emails = new Map<string, string>()
  for (const u of users) {
    const email = String(u.email).trim().toLowerCase()
    const other = emails.get(email)
    if (other && other !== u.id) throw new Error(`Two people share the email ${email}; merge them before copying.`)
    emails.set(email, String(u.id))
  }

  const notes: string[] = []
  const changed: Phase1Result['changed'] = { identities: 0, memberships: 0, sites: 0, domains: 0, sessions: 0, auth_tokens: 0, schema_versions: 0 }
  const host = s.primary_domain == null || s.primary_domain === '' ? null : normaliseHostname(String(s.primary_domain))
  if (s.primary_domain && !host) notes.push(`The primary domain "${s.primary_domain}" is not a hostname, so no domain was recorded.`)

  install.transaction(() => {
    // Slug: from the name the first time, then kept (a rename later must not move links).
    const existingSite = install.prepare('SELECT slug, storage_ref FROM sites WHERE id = ?').get(siteId) as { slug: string; storage_ref: string } | undefined
    let slug = existingSite?.slug ?? siteSlug(String(s.name))
    if (!existingSite) {
      const base = slug
      for (let n = 2; install.prepare('SELECT 1 FROM sites WHERE slug = ? UNION SELECT 1 FROM slug_tombstones WHERE slug = ?').get(slug, slug); n++) slug = `${base}-${n}`
    }
    // last_published_at is not in this row. A re-sync must not clear the time of the last live release.
    // storage_ref is set only when the row is new (a classic file the move has not seen). An existing row,
    // including one that is already v2, is never written back to legacy.
    const siteRow: Record<string, unknown> = { id: siteId, slug, name: String(s.name), status: 'active', created_at: s.created_at, primary_host: host }
    if (!existingSite) siteRow.storage_ref = 'legacy'
    changed.sites += upsert(install, 'sites', ['id'], siteRow)

    const known = new Set((install.prepare('SELECT id FROM identities').all() as { id: string }[]).map((r) => String(r.id)))
    for (const u of users) {
      // A person install.db already has is left alone. The site file is not a source for their name, password,
      // status or last sign-in. A person it has never seen is inserted once (a file from before the copy).
      if (!known.has(String(u.id))) {
        const identity: Record<string, unknown> = {
          id: u.id,
          email: String(u.email).trim().toLowerCase(),
          name: u.name,
          password_hash: hasPassword ? u.password_hash : null,
          status: u.status,
          created_at: u.created_at,
          last_login_at: hasLastLogin ? u.last_login_at : null,
          platform_operator: hasRoles && u.is_operator ? 1 : 0,
        }
        if (hasTotp) identity.totp = u.totp
        changed.identities += upsert(install, 'identities', ['id'], identity)
      }
      // A role the site file holds that install.db lacks is copied in (never over an existing membership).
      if (hasRoles && u.role !== 'none') {
        changed.memberships += install
          .prepare('INSERT OR IGNORE INTO memberships (identity_id, site_id, role, status, invited_by, created_at) VALUES (?, ?, ?, ?, NULL, ?)')
          .run(u.id, siteId, roleFromStored(String(u.role)), MEMBERSHIP_STATUS[String(u.status)] ?? 'removed', u.created_at).changes
      }
    }

    // The primary domain. Phase 1 records only the primary; other rows for this site (none exist yet) are left alone.
    const domainId = host ? `dom_${createHash('sha256').update(`${siteId}\n${host}`).digest('hex').slice(0, 26)}` : null
    if (host && domainId) {
      changed.domains += upsert(install, 'domains', ['id'], { id: domainId, site_id: siteId, hostname: host, kind: 'custom', role: 'primary', status: 'active', verification: '{"method":"legacy"}', created_at: s.created_at, verified_at: s.created_at })
    }
    changed.domains += prune(install, 'domains', 'id', new Set(domainId ? [domainId] : []), "site_id = ? AND role = 'primary' AND kind = 'custom'", [siteId])

    // Sessions and tokens are not copied here. adoptSessionAuthority does that once, and does not prune.
    // skipSessions is still accepted so existing callers keep compiling.
    void opts.skipSessions

    if (migrations) {
      // migrated_at moves only when the site's schema version does, so a re-run with no change writes nothing.
      const prev = install.prepare('SELECT schema_version FROM schema_versions WHERE site_id = ?').get(siteId) as { schema_version: string } | undefined
      const keep = prev?.schema_version === migrations ? ['migrated_at'] : []
      changed.schema_versions += upsert(install, 'schema_versions', ['site_id'], { site_id: siteId, schema_version: migrations, migrated_at: now, last_error: null }, keep)
    }
  })()
  return { siteId, changed, notes }
}
