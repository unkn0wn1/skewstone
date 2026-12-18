// ADR 0031: a token is its person. One token works on every site the person can open, with their role there; a site
// list only narrows it; someone else's token is managed on every site it reaches.
import { eq } from 'drizzle-orm'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { changes, users } from '../../server/db/schema'
import { guiPrincipal, invoke } from '../../server/services/agent/operations'
import { tokenById } from '../../server/services/agent/token-store'
import { authenticateAgent, createAgentToken, listAgentTokens, revokeAgentToken, updateAgentToken } from '../../server/services/agent/tokens'
import { regenerateAgentToken } from '../../server/services/agent/user-tokens'
import type { ActingAs, ServiceCtx } from '../../server/services/context'
import { syncInstallFromSite } from '../../server/services/multisite/phase1'
import { addMember, provisionSite, removeMember } from '../../server/services/multisite/sites'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { callOperation, code } from '../agent-helpers'
import { singleSiteFixture, type SiteFixture } from './fixture'

const REASON = 'The owner asked for this in the chat.'

let f: SiteFixture
let pool: SitePool
let A: ServiceCtx
let B: ServiceCtx
let C: ServiceCtx
let ids: { A: string; B: string; C: string }
const as = (id: string, role: ActingAs['role'], isOperator = false): ActingAs => ({ id, role, isOperator })
let kate: { onA: ActingAs; onB: ActingAs }
let host: ActingAs
let spencer: ActingAs

beforeEach(() => {
  f = singleSiteFixture()
  syncInstallFromSite(f.handle.sqlite, f.install)
  const legacy = new SiteRuntime(f.ctx.siteId, { root: f.dir, db: f.path, media: join(f.dir, 'media'), releases: join(f.dir, 'releases'), current: join(f.dir, 'current') } as never, f.handle, createDefaultRegistry())
  pool = new SitePool({ cap: 8, dataRoot: f.dir, migrations: loadMigrationsFromDir, install: f.install, legacy: () => legacy })
  // Kate: publisher on site #1 (A), admin on B, nothing on C. The host is the platform operator. Spencer: admin on A only.
  const b = provisionSite(f.install, pool, f.dir, { name: 'Harbour', slug: 'harbour', adminIdentityId: f.people.host.id })
  const c = provisionSite(f.install, pool, f.dir, { name: 'Canal', slug: 'canal', adminIdentityId: f.people.host.id })
  addMember(f.install, pool, b.siteId, f.people.publisher.id, 'admin')
  A = f.ctx
  B = pool.get({ id: b.siteId, slug: b.slug, storageRef: 'v2', status: 'active' }).ctx()
  C = pool.get({ id: c.siteId, slug: c.slug, storageRef: 'v2', status: 'active' }).ctx()
  ids = { A: A.siteId, B: b.siteId, C: c.siteId }
  kate = { onA: as(f.people.publisher.id, 'publisher'), onB: as(f.people.publisher.id, 'admin') }
  host = as(f.people.host.id, 'none', true)
  spencer = as(f.people.admin.id, 'admin')
})

afterEach(() => {
  pool.closeAll()
  f.close()
})

describe('one token, every site the person can open (ADR 0031)', () => {
  it('acts with the role on each site: publisher on A, admin on B, nothing on C', async () => {
    const { secret, token } = createAgentToken(A, kate.onA, { name: 'Kate\'s Claude' })
    expect(token.siteIds).toBeNull()
    const onA = authenticateAgent(A, secret, null)
    const onB = authenticateAgent(B, secret, null)
    expect(onA.actor).toMatchObject({ id: f.people.publisher.id, role: 'publisher', isOperator: false })
    expect(onB.actor).toMatchObject({ id: f.people.publisher.id, role: 'admin', isOperator: false })
    expect(await code(() => callOperation(A, onA, 'list_users'))).toBe('forbidden')
    expect(await code(() => callOperation(B, onB, 'list_users'))).toBe('ok')
    expect(() => authenticateAgent(C, secret, null)).toThrow(/no access to this site/)
    expect(await code(() => authenticateAgent(C, secret, null))).toBe('forbidden')
  })

  it('writes the person row and token stub in a v2 site file at the first call there', () => {
    const { secret, token } = createAgentToken(A, kate.onA, { name: 'Kate\'s Claude' })
    expect(B.db.select().from(users).where(eq(users.id, f.people.publisher.id)).get()).toBeTruthy()
    authenticateAgent(B, secret, null)
    const stub = (B.db as unknown as { $client: import('better-sqlite3').Database }).$client.prepare('SELECT secret_hash FROM agent_tokens WHERE id = ?').get(token.id)
    expect(stub).toEqual({ secret_hash: `install:${token.id}` })
    // An operator acts on a site with no membership and no people row yet, as in the builder.
    const op = createAgentToken(A, host, { name: 'NOC' })
    const d = provisionSite(f.install, pool, f.dir, { name: 'Dock', slug: 'dock', adminIdentityId: f.people.publisher.id })
    const D = pool.get({ id: d.siteId, slug: d.slug, storageRef: 'v2', status: 'active' }).ctx()
    expect(D.db.select().from(users).where(eq(users.id, f.people.host.id)).get()).toBeUndefined()
    expect(authenticateAgent(D, op.secret, null).actor).toMatchObject({ id: f.people.host.id, isOperator: true })
    expect(D.db.select().from(users).where(eq(users.id, f.people.host.id)).get()).toBeTruthy()
  })

  it('stops on a site when the membership there ends, and keeps working elsewhere', () => {
    const { secret, token } = createAgentToken(A, kate.onA, { name: 'Kate\'s Claude' })
    expect(listAgentTokens(B, host).map((t) => t.id)).toContain(token.id)
    removeMember(f.install, ids.B, f.people.publisher.id)
    expect(() => authenticateAgent(B, secret, null)).toThrow(/no access to this site/)
    expect(authenticateAgent(A, secret, null).actor.role).toBe('publisher')
    expect(listAgentTokens(B, host).map((t) => t.id)).not.toContain(token.id)
  })
})

describe('a site list only narrows', () => {
  it('a limited token is refused outside its list', async () => {
    const { secret, token } = createAgentToken(B, kate.onB, { name: 'Harbour only', siteIds: [ids.B] })
    expect(authenticateAgent(B, secret, null).actor.role).toBe('admin')
    expect(() => authenticateAgent(A, secret, null)).toThrow(/limited to other sites/)
    expect(await code(() => authenticateAgent(A, secret, null))).toBe('forbidden')
    expect(listAgentTokens(B, host).map((t) => t.id)).toContain(token.id)
    expect(listAgentTokens(A, spencer).map((t) => t.id)).not.toContain(token.id)
  })

  it('names only sites the owner can open, and a token cannot change its own list', async () => {
    expect(await code(() => createAgentToken(A, kate.onA, { name: 'x', siteIds: [ids.C] }))).toBe('validation_failed')
    expect(await code(() => createAgentToken(A, kate.onA, { name: 'x', siteIds: ['site_nope'] }))).toBe('validation_failed')
    const own = createAgentToken(B, kate.onB, { name: 'Mine' })
    const agent = authenticateAgent(B, own.secret, null)
    expect(await code(() => callOperation(B, agent, 'update_token', { token_id: own.token.id, site_ids: [ids.B], reason: REASON }))).toBe('forbidden')
    updateAgentToken(B, kate.onB, own.token.id, { siteIds: [ids.A] })
    expect(() => authenticateAgent(B, own.secret, null)).toThrow(/limited to other sites/)
    expect(authenticateAgent(A, own.secret, null).actor.role).toBe('publisher')
  })

  it('a token made for someone else is pinned to sites where its maker may act as them', async () => {
    const forKate = createAgentToken(B, host, { name: 'Kate\'s bot', ownerUserId: f.people.publisher.id })
    expect(forKate.token.siteIds).toEqual([ids.B])
    expect(() => authenticateAgent(A, forKate.secret, null)).toThrow(/limited to other sites/)
    expect(await code(() => createAgentToken(B, host, { name: 'x', ownerUserId: f.people.publisher.id, siteIds: null }))).toBe('validation_failed')
    // Spencer is admin on A only: he cannot hand Kate a token that also works on B.
    expect(await code(() => createAgentToken(A, spencer, { name: 'x', ownerUserId: f.people.publisher.id, siteIds: [ids.A, ids.B] }))).toBe('forbidden')
    expect(createAgentToken(A, spencer, { name: 'Kate on A', ownerUserId: f.people.publisher.id }).token.siteIds).toEqual([ids.A])
  })

  it('a token for an operator follows that person, unless a list is named', async () => {
    f.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(f.people.admin.id)
    const followed = createAgentToken(A, host, { name: 'Ops', ownerUserId: f.people.admin.id })
    expect(followed.token.siteIds).toBeNull()
    expect(authenticateAgent(B, followed.secret, null).actor.isOperator).toBe(true)
    expect(authenticateAgent(C, followed.secret, null).actor.isOperator).toBe(true)
    const named = createAgentToken(A, host, { name: 'Ops here', ownerUserId: f.people.admin.id, siteIds: [ids.A] })
    expect(named.token.siteIds).toEqual([ids.A])
    expect(() => authenticateAgent(B, named.secret, null)).toThrow(/limited to other sites/)
  })

  it('a token minting a token stays inside its own sites', async () => {
    const parent = createAgentToken(B, kate.onB, { name: 'Harbour only', siteIds: [ids.B] })
    const agent = authenticateAgent(B, parent.secret, null)
    const child = callOperation(B, agent, 'create_token', { name: 'Child', reason: REASON }) as { token: { siteIds: string[] | null } }
    expect(child.token.siteIds).toEqual([ids.B])
    expect(await code(() => callOperation(B, agent, 'create_token', { name: 'Wide', site_ids: null, reason: REASON }))).toBe('forbidden')
    expect(await code(() => callOperation(B, agent, 'create_token', { name: 'Wide', site_ids: [ids.A, ids.B], reason: REASON }))).toBe('forbidden')
  })
})

describe('someone else\'s token is managed on every site it reaches', () => {
  it('changing or revoking it needs the token right on each of those sites; the owner may always revoke', async () => {
    const own = createAgentToken(A, kate.onA, { name: 'Kate\'s Claude' })
    expect(await code(() => updateAgentToken(A, spencer, own.token.id, { name: 'Renamed' }))).toBe('forbidden')
    expect(await code(() => revokeAgentToken(A, spencer, own.token.id))).toBe('forbidden')
    expect(updateAgentToken(A, host, own.token.id, { name: 'Renamed' }).name).toBe('Renamed')
    expect(await code(() => updateAgentToken(A, host, own.token.id, { siteIds: null }))).toBe('validation_failed')
    expect(revokeAgentToken(A, kate.onA, own.token.id).status).toBe('revoked')
  })

  it('rotating someone else\'s unlimited token pins it to the sites it reaches now', () => {
    const own = createAgentToken(A, kate.onA, { name: 'Kate\'s Claude' })
    const rotated = regenerateAgentToken(B, host, own.token.id)
    expect([...rotated.token.siteIds!].sort()).toEqual([ids.A, ids.B].sort())
    addMember(f.install, pool, ids.C, f.people.publisher.id, 'designer')
    expect(() => authenticateAgent(C, rotated.secret, null)).toThrow(/limited to other sites/)
    // The owner's own rotation keeps their choice.
    const mine = createAgentToken(B, kate.onB, { name: 'Mine' })
    expect(regenerateAgentToken(B, kate.onB, mine.token.id).token.siteIds).toBeNull()
  })

  it('an operator\'s token still follows that person when someone else rotates it', () => {
    f.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(f.people.admin.id)
    const ops = createAgentToken(A, host, { name: 'Ops', ownerUserId: f.people.admin.id })
    const rotated = regenerateAgentToken(B, host, ops.token.id)
    expect(rotated.token.siteIds).toBeNull()
    const later = provisionSite(f.install, pool, f.dir, { name: 'Later', slug: 'later', adminIdentityId: f.people.host.id })
    const onLater = pool.get({ id: later.siteId, slug: later.slug, storageRef: 'v2', status: 'active' }).ctx()
    expect(authenticateAgent(onLater, rotated.secret, null).actor.isOperator).toBe(true)
  })

  it('an operator\'s pinned token can follow that person again, set by another operator only', async () => {
    f.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(f.people.publisher.id)
    // A token issued before operator tokens followed their person: pinned to the site it was made on.
    const pinned = createAgentToken(A, host, { name: 'Kate on A', ownerUserId: f.people.publisher.id, siteIds: [ids.A] })
    expect(() => authenticateAgent(C, pinned.secret, null)).toThrow(/limited to other sites/)
    // Spencer manages tokens on A, but cannot act as an operator, so he cannot widen it.
    expect(await code(() => updateAgentToken(A, spencer, pinned.token.id, { siteIds: null }))).toBe('forbidden')
    expect(updateAgentToken(A, host, pinned.token.id, { siteIds: null }).siteIds).toBeNull()
    expect(authenticateAgent(C, pinned.secret, null).actor.isOperator).toBe(true)
  })

  it('update_token records no undo snapshot (token changes are audited, not undone)', () => {
    const own = createAgentToken(B, kate.onB, { name: 'Mine' })
    invoke(B, guiPrincipal(kate.onB), 'update_token', { token_id: own.token.id, siteIds: [ids.B] })
    expect(tokenById(f.install, own.token.id)!.siteIds).toEqual([ids.B])
    const snaps = B.db.select().from(changes).where(eq(changes.kind, 'snapshot')).all().filter((r) => (r.snapshot as { op?: string } | null)?.op === 'update_token')
    expect(snaps).toHaveLength(0)
  })
})
