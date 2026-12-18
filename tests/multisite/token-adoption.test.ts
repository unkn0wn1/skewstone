// ADR 0031: agent tokens move from the site file into install.db, each pinned to the site it was made on. Tokens are
// written into a real fixture's site file the way the old code stored them, then the file is opened the way a server
// opens it (openSiteWithInstall).
import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { sha256 } from '../../server/services/auth'
import { adoptSiteTokens, tokenById } from '../../server/services/agent/token-store'
import { authenticateAgent, revokeAgentToken } from '../../server/services/agent/tokens'
import type { ServiceCtx } from '../../server/services/context'
import { openSiteWithInstall } from '../../server/services/install-db'
import { openInstallDb } from '../../server/services/multisite/phase1'
import { addMember, provisionSite } from '../../server/services/multisite/sites'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { singleSiteFixture, type SiteFixture } from './fixture'

const DENY_MENU = [{ label: 'Hands off the menu', actions: '*', targets: { siteParts: ['menu'] }, result: 'deny' }]

interface Legacy { id: string; secret: string; owner: string; status: 'active' | 'paused' | 'revoked'; extra?: Record<string, unknown> }

/** A token row as the code before ADR 0031 wrote it into the site file. */
function writeLegacy(f: SiteFixture, t: Legacy) {
  f.handle.sqlite.prepare(`INSERT INTO agent_tokens (id, site_id, owner_user_id, name, secret_hash, prefix, access, rules, always_allow_permanent, limits, ip_allow, status, paused_reason, expires_at, created_at, created_by, last_used_at, last_used_ip, revoked_at)
    VALUES (@id, @site_id, @owner, @name, @hash, @prefix, 'draft', @rules, 0, @limits, @ip_allow, @status, @paused_reason, @expires_at, '2026-11-01T09:00:00.000Z', @owner, @last_used_at, @last_used_ip, @revoked_at)`).run({
    id: t.id, site_id: f.ctx.siteId, owner: t.owner, name: `Token ${t.id}`, hash: sha256(t.secret), prefix: t.secret.slice(0, 8),
    rules: '[]', limits: null, ip_allow: null, status: t.status, paused_reason: null, expires_at: null, last_used_at: null, last_used_ip: null, revoked_at: null,
    ...t.extra,
  })
}

const siteRows = (f: { sqlite: SiteFixture['handle']['sqlite'] }) =>
  f.sqlite.prepare('SELECT id, secret_hash AS hash, status FROM agent_tokens ORDER BY id').all() as { id: string; hash: string; status: string }[]
const installRows = (install: SiteFixture['install']) => install.prepare('SELECT * FROM agent_tokens ORDER BY id').all()

let f: SiteFixture
let open: ReturnType<typeof openSiteWithInstall> | null = null
afterEach(() => {
  open?.sqlite.close()
  open = null
  f.close()
})

/** Close the site file and open it again as a server does on boot. */
function reopen() {
  ;(open?.sqlite ?? f.handle.sqlite).close()
  open = openSiteWithInstall(f.path, loadMigrationsFromDir(), { install: f.install })
  const ctx: ServiceCtx = { db: open.db, siteId: f.ctx.siteId, registry: f.ctx.registry, now: () => new Date('2026-12-13T12:00:00Z') }
  return ctx
}

function legacySite() {
  f = singleSiteFixture()
  const { admin, publisher, designer, gone } = f.people
  const tokens: Record<string, Legacy> = {
    admin: { id: 'tok_admin', secret: 'sbt_admin_secret_aaaaaaaaaaaaaaaaaaaa', owner: admin.id, status: 'active', extra: { rules: JSON.stringify(DENY_MENU), limits: JSON.stringify({ perHour: 30 }), ip_allow: JSON.stringify(['203.0.113.0/24']), expires_at: '2027-02-01T00:00:00.000Z', last_used_at: '2026-12-01T10:00:00.000Z', last_used_ip: '203.0.113.9' } },
    publisher: { id: 'tok_pub', secret: 'sbt_publisher_secret_bbbbbbbbbbbbbbbb', owner: publisher.id, status: 'paused', extra: { paused_reason: 'Three blocked attempts in ten minutes.' } },
    editor: { id: 'tok_ed', secret: 'sbt_editor_secret_cccccccccccccccccccc', owner: designer.id, status: 'revoked', extra: { revoked_at: '2026-11-20T00:00:00.000Z' } },
    gone: { id: 'tok_gone', secret: 'sbt_gone_secret_dddddddddddddddddddddd', owner: gone.id, status: 'active' },
  }
  for (const t of Object.values(tokens)) writeLegacy(f, t)
  // A change made with the admin's token: the site file's foreign key must still hold once the token has moved.
  f.handle.sqlite.prepare(`INSERT INTO changes (id, site_id, token_id, owner_user_id, kind, title, reason, status, targets, created_at, updated_at)
    VALUES ('chg_1', ?, 'tok_admin', ?, 'content', 'Edit', 'Asked to', 'published', '[]', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z')`).run(f.ctx.siteId, admin.id)
  return tokens
}

describe('agent tokens move into install.db (ADR 0031)', () => {
  it('moves every token on open, pinned to its site, rights and state unchanged, and leaves a stub behind', () => {
    const tokens = legacySite()
    const before = f.handle.sqlite.prepare('SELECT * FROM agent_tokens ORDER BY id').all() as Record<string, unknown>[]
    const ctx = reopen()
    for (const old of before) {
      const moved = tokenById(f.install, old.id as string)!
      expect(moved, old.id as string).toMatchObject({
        ownerUserId: old.owner_user_id, name: old.name, secretHash: old.secret_hash, prefix: old.prefix, access: old.access,
        rules: JSON.parse(old.rules as string), limits: old.limits ? JSON.parse(old.limits as string) : null, ipAllow: old.ip_allow ? JSON.parse(old.ip_allow as string) : null,
        siteIds: [f.ctx.siteId], createdSiteId: f.ctx.siteId, status: old.status, pausedReason: old.paused_reason, expiresAt: old.expires_at,
        createdAt: old.created_at, createdBy: old.created_by, lastUsedAt: old.last_used_at, lastUsedIp: old.last_used_ip, revokedAt: old.revoked_at,
      })
    }
    expect(siteRows(open!)).toEqual(before.map((r) => ({ id: r.id, hash: `install:${r.id}`, status: r.status })))
    expect(open!.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([])

    const signed = authenticateAgent(ctx, tokens.admin!.secret, '203.0.113.9')
    expect(signed.token.id).toBe('tok_admin')
    expect(signed.actor).toMatchObject({ id: f.people.admin.id, role: 'admin' })
    expect(() => authenticateAgent(ctx, tokens.admin!.secret, '198.51.100.1')).toThrow(/address/)
    expect(() => authenticateAgent(ctx, tokens.publisher!.secret, null)).toThrow(/Three blocked attempts/)
    expect(() => authenticateAgent(ctx, tokens.editor!.secret, null)).toThrow(/not valid/)
    expect(() => authenticateAgent(ctx, tokens.gone!.secret, null)).toThrow(/not valid/)
  })

  it('is idempotent: opening again changes nothing in either file', () => {
    legacySite()
    reopen()
    const install = installRows(f.install)
    const site = open!.sqlite.prepare('SELECT * FROM agent_tokens ORDER BY id').all()
    reopen()
    reopen()
    expect(installRows(f.install)).toEqual(install)
    expect(open!.sqlite.prepare('SELECT * FROM agent_tokens ORDER BY id').all()).toEqual(site)
    expect(adoptSiteTokens(open!.sqlite, f.install)).toEqual({ moved: 0, orphans: 0 })
  })

  it('a restored older site file cannot bring back a revoked token', () => {
    const tokens = legacySite()
    const backup = join(f.dir, 'backup.db')
    f.handle.sqlite.prepare('VACUUM INTO ?').run(backup)
    const ctx = reopen()
    revokeAgentToken(ctx, { id: f.people.admin.id, role: 'admin', isOperator: false }, 'tok_admin')
    open!.sqlite.close()
    copyFileSync(backup, f.path)
    open = openSiteWithInstall(f.path, loadMigrationsFromDir(), { install: f.install })
    const restored: ServiceCtx = { ...ctx, db: open.db }
    expect(tokenById(f.install, 'tok_admin')!.status).toBe('revoked')
    expect(siteRows(open).find((r) => r.id === 'tok_admin')!.hash).toBe('install:tok_admin')
    expect(() => authenticateAgent(restored, tokens.admin!.secret, '203.0.113.9')).toThrow(/not valid/)
  })

  it('leaves a token whose owner is not a person of the install where it was, and moves nothing', () => {
    legacySite()
    const empty = openInstallDb(':memory:')
    try {
      expect(adoptSiteTokens(f.handle.sqlite, empty)).toEqual({ moved: 0, orphans: 4 })
      expect(installRows(empty)).toEqual([])
      expect(siteRows({ sqlite: f.handle.sqlite }).every((r) => !r.hash.startsWith('install:'))).toBe(true)
    } finally {
      empty.close()
    }
  })

  it('a moved token works only on its own site, even where its owner is an admin', () => {
    const tokens = legacySite()
    const ctx = reopen()
    const legacy = new SiteRuntime(f.ctx.siteId, { root: f.dir, db: f.path, media: join(f.dir, 'media'), releases: join(f.dir, 'releases'), current: join(f.dir, 'current') } as never, open!, createDefaultRegistry())
    const pool = new SitePool({ cap: 4, dataRoot: f.dir, migrations: loadMigrationsFromDir, install: f.install, opened: () => legacy })
    const b = provisionSite(f.install, pool, f.dir, { name: 'Second site', slug: 'second', adminIdentityId: f.people.host.id, rootDomain: 'skewstone.com' })
    try {
      addMember(f.install, pool, b.siteId, f.people.admin.id, 'admin')
      const onB = pool.get({ id: b.siteId, slug: 'second', storageRef: 'v2', status: 'active' }).ctx()
      expect(authenticateAgent(ctx, tokens.admin!.secret, '203.0.113.9').token.id).toBe('tok_admin')
      expect(() => authenticateAgent(onB, tokens.admin!.secret, '203.0.113.9')).toThrow(/limited to other sites/)
    } finally {
      pool.close(b.siteId)
    }
  })
})
