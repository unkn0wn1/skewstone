// create_site with a kit. content false is the look only. The kit keys are the ones in SITE_KITS.
import { and, eq } from 'drizzle-orm'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { brandPacks, pages, siteParts, templates, versions } from '../../server/db/schema'
import { guiPrincipal, invoke } from '../../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../../server/services/agent/tokens'
import type { ActingAs, ServiceCtx } from '../../server/services/context'
import { syncInstallFromSite } from '../../server/services/multisite/phase1'
import { setMultisite } from '../../server/services/multisite/state'
import { STARTER_TEMPLATES } from '../../server/services/seed-data'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { SITE_KIT_ALIASES, SITE_KITS, resolveSiteKit, unknownKitMessage } from '../../shared/kits'
import { callOperation } from '../agent-helpers'
import { singleSiteFixture, type SiteFixture } from './fixture'

const REASON = 'The owner asked for a site from a kit.'
const KITS = ['riverside', 'lumenvale'] as const

let f: SiteFixture
let pool: SitePool
let host: ActingAs

describe('kit names', () => {
  it('names every kit, and keeps the old template names', () => {
    expect(unknownKitMessage('missing')).toBe('There is no kit called "missing". Kits: riverside, lumenvale, haven, ledger, atelier, gather.')
    expect(resolveSiteKit('haven')?.key).toBe('haven')
    expect(resolveSiteKit('ledger')?.key).toBe('ledger')
    expect(resolveSiteKit('atelier')?.key).toBe('atelier')
    expect(resolveSiteKit('gather')?.key).toBe('gather')
    for (const alias of ['riverside', 'lumenvale'] as const) {
      expect(resolveSiteKit(alias)?.key).toBe(SITE_KITS[SITE_KIT_ALIASES[alias]].key)
    }
  })
})

describe('create_site from a kit', () => {
  beforeEach(() => {
    f = singleSiteFixture()
    syncInstallFromSite(f.handle.sqlite, f.install)
    const legacy = new SiteRuntime(f.ctx.siteId, { root: f.dir, db: f.path, media: join(f.dir, 'media'), releases: join(f.dir, 'releases'), current: join(f.dir, 'current') } as never, f.handle, createDefaultRegistry())
    pool = new SitePool({ cap: 8, dataRoot: f.dir, migrations: loadMigrationsFromDir, install: f.install, legacy: () => legacy })
    setMultisite({ install: f.install, pool, dataRoot: f.dir, legacySiteId: f.ctx.siteId, rootDomain: 'skewstone.example' })
    host = { id: f.people.host.id, role: 'none', isOperator: true }
  })

  afterEach(() => {
    setMultisite(null)
    pool.closeAll()
    f.close()
  })

  function published(ctx: ServiceCtx, versionId: string | null): Record<string, unknown> {
    if (!versionId) throw new Error('Nothing is published.')
    const row = ctx.db.select({ doc: versions.doc }).from(versions).where(eq(versions.id, versionId)).get()
    if (!row) throw new Error(`Missing version ${versionId}.`)
    return row.doc
  }

  function siteCount(): number {
    return (f.install.prepare('SELECT count(*) AS n FROM sites').get() as { n: number }).n
  }

  async function createdSite(result: unknown): Promise<ServiceCtx> {
    const created = (await result) as { siteId: string; slug: string }
    return pool.get({ id: created.siteId, slug: created.slug, storageRef: 'v2', status: 'active' }).ctx()
  }

  it.each(KITS)('create_site %s with content false has the look and no pages', async (key) => {
    const kit = SITE_KITS[key]
    const { secret } = createAgentToken(f.ctx, host, { name: 'Host' })
    const agent = authenticateAgent(f.ctx, secret, null)
    const ctx = await createdSite(callOperation(f.ctx, agent, 'create_site', {
      name: kit.label,
      slug: key,
      kit: key,
      content: false,
      reason: REASON,
    }))
    expect(ctx.db.select().from(pages).all()).toEqual([])
    expect(ctx.db.select({ key: templates.key }).from(templates).all().map((row) => row.key).sort()).toEqual(Object.keys(STARTER_TEMPLATES).sort())
    const brand = ctx.db.select().from(brandPacks).get()
    expect(published(ctx, brand?.publishedVersionId ?? null).tokens).toEqual(kit.look.brand.tokens)
    const header = ctx.db.select().from(siteParts).where(eq(siteParts.key, 'header')).get()
    expect(published(ctx, header?.publishedVersionId ?? null)).toMatchObject({
      style: kit.look.header.style,
      appearance: kit.look.header.appearance,
      overHero: kit.look.header.overHero,
      cta: null,
      utility: null,
    })
    const menu = ctx.db.select().from(siteParts).where(and(eq(siteParts.kind, 'menu'), eq(siteParts.key, 'main'))).get()
    expect(published(ctx, menu?.publishedVersionId ?? null).items).toEqual([])
    expect(f.install.prepare('SELECT status FROM sites WHERE id = ?').get(ctx.siteId)).toEqual({ status: 'active' })
    const audit = f.install.prepare("SELECT detail FROM audit_events WHERE site_id = ? AND action = 'site.kit_applied'").get(ctx.siteId) as { detail: string }
    expect(JSON.parse(audit.detail)).toEqual({ kit: key, content: false })
  }, 180_000)

  it.each(KITS)('create_site %s with content makes a site that has pages', async (key) => {
    const { secret } = createAgentToken(f.ctx, host, { name: 'Host' })
    const agent = authenticateAgent(f.ctx, secret, null)
    const input = { name: SITE_KITS[key].label, slug: key, kit: key, reason: REASON, ...(key === 'lumenvale' ? { content: true } : {}) }
    const ctx = await createdSite(callOperation(f.ctx, agent, 'create_site', input))
    const rows = ctx.db.select({ published: pages.publishedVersionId }).from(pages).all()
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((row) => row.published)).toBe(true)
    const menu = ctx.db.select().from(siteParts).where(and(eq(siteParts.kind, 'menu'), eq(siteParts.key, 'main'))).get()
    expect((published(ctx, menu?.publishedVersionId ?? null).items as unknown[]).length).toBeGreaterThan(0)
    expect(f.install.prepare('SELECT status FROM sites WHERE id = ?').get(ctx.siteId)).toEqual({ status: 'active' })
    const audit = f.install.prepare("SELECT detail FROM audit_events WHERE site_id = ? AND action = 'site.kit_applied'").get(ctx.siteId) as { detail: string }
    expect(JSON.parse(audit.detail)).toEqual({ kit: key, content: true })
  }, 400_000)

  it('the builder uses the same operation for the look only', async () => {
    const ctx = await createdSite(invoke(f.ctx, guiPrincipal(host), 'create_site', { name: 'Vale', slug: 'vale', kit: 'lumenvale', content: false }))
    expect(ctx.db.select().from(pages).all()).toEqual([])
    const brand = ctx.db.select().from(brandPacks).get()
    expect(published(ctx, brand?.publishedVersionId ?? null).tokens).toEqual(SITE_KITS.lumenvale.look.brand.tokens)
  }, 180_000)

  it('refuses an unknown kit and names the keys, and creates no site', () => {
    const { secret } = createAgentToken(f.ctx, host, { name: 'Host' })
    const agent = authenticateAgent(f.ctx, secret, null)
    const before = siteCount()
    expect(() => callOperation(f.ctx, agent, 'create_site', { name: 'Nowhere', kit: 'missing', reason: REASON })).toThrow('There is no kit called "missing". Kits: riverside, lumenvale, haven, ledger, atelier, gather.')
    expect(() => invoke(f.ctx, guiPrincipal(host), 'create_site', { name: 'Nowhere', kit: 'missing' })).toThrow('There is no kit called "missing". Kits: riverside, lumenvale, haven, ledger, atelier, gather.')
    expect(siteCount()).toBe(before)
  })
})
