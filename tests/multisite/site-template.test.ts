// Multisite stage 8 (ADR 0021 phase 6): the public demo's Riverside pantry as a site template. A site made from it is
// an ordinary v2 site: the Riverside pages and published files and its own built-in address. The kit's banner says the
// site is the public demo, so only the demo build publishes it. A failure leaves nothing behind.
import { existsSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import * as kitsApply from '../../server/services/kits/apply'
import { linkInstall } from '../../server/services/install-db'
import { openInstallDb, importClassicSite } from '../../server/services/multisite/phase1'
import { provisionFromKit } from '../../server/services/multisite/site-templates'
import { v2SitePaths } from '../../server/services/multisite/site-paths'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import { appRoot } from '../../shared/app-root'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { singleSiteFixture, type SiteFixture } from './fixture'

let target: SiteFixture
let install: ReturnType<typeof openInstallDb>
let pool: SitePool

beforeEach(() => {
  target = singleSiteFixture()
  install = target.install
  importClassicSite(target.handle.sqlite, install)
  const legacy = new SiteRuntime(target.ctx.siteId, { root: target.dir, db: target.path, media: join(target.dir, 'media') }, target.handle, createDefaultRegistry())
  pool = new SitePool({ cap: 8, dataRoot: target.dir, migrations: loadMigrationsFromDir, install, opened: () => legacy })
})

afterEach(() => {
  vi.restoreAllMocks()
  pool.closeAll()
  install.close()
  target.close()
})

function files(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name))
      else out.push(relative(dir, join(d, e.name)))
    }
  }
  walk(dir)
  return out.sort()
}

function pageSlugs(dbPath: string): string[] {
  const db = new Database(dbPath, { readonly: true })
  const rows = db.prepare('SELECT slug FROM pages ORDER BY slug').all() as { slug: string }[]
  db.close()
  return rows.map((r) => r.slug)
}

describe('riverside site template', () => {
  it('makes an ordinary site with the Riverside pages, photos and published files', async () => {
    const { siteId, slug } = await provisionFromKit(install, pool, target.dir, {
      kit: 'riverside',
      slug: 'riverside',
      adminIdentityId: target.people.admin.id,
      rootDomain: 'skewstone.example',
    })
    expect(slug).toBe('riverside')
    const site = install.prepare('SELECT status, storage_ref AS ref, name FROM sites WHERE id = ?').get(siteId) as { status: string; ref: string; name: string }
    expect(site).toEqual({ status: 'active', ref: 'v2', name: 'Riverside Community Pantry' })
    expect(install.prepare("SELECT hostname FROM domains WHERE site_id = ? AND kind = 'builtin'").get(siteId)).toEqual({ hostname: 'riverside.skewstone.example' })
    expect(install.prepare("SELECT role FROM memberships WHERE site_id = ? AND identity_id = ? AND status = 'active'").get(siteId, target.people.admin.id)).toEqual({ role: 'admin' })

    const paths = v2SitePaths(target.dir, siteId)
    const release = readlinkSync(join(paths.root, 'current'))
    const html = readFileSync(join(paths.root, release, 'index.html'), 'utf8')
    expect(html).toContain('Fresh food for Riverside')
    expect(html).not.toContain('public Skewstone demo')
    expect(html).not.toContain('demo-admin.skewstone.com')
    expect(html).toContain('noindex')

    pool.close(siteId)
    // The same content as the demo's golden snapshot (both apply the riverside kit; demo-sandbox.test.ts checks the snapshot).
    expect(pageSlugs(paths.db)).toEqual(['', 'about', 'get-food', 'give-food', 'stories'])
    const db = new Database(paths.db, { readonly: true })
    expect((db.prepare('SELECT count(*) AS n FROM media').get() as { n: number }).n).toBe(14)
    expect((db.prepare("SELECT count(*) AS n FROM site_parts WHERE kind = 'header'").get() as { n: number }).n).toBe(1)
    expect((db.prepare("SELECT count(*) AS n FROM site_parts WHERE kind = 'footer'").get() as { n: number }).n).toBe(1)
    expect((db.prepare("SELECT count(*) AS n FROM site_parts WHERE kind = 'menu' AND key = 'main'").get() as { n: number }).n).toBe(1)
    db.close()
    const published = files(join(paths.root, release))
    for (const page of ['index.html', 'about/index.html', 'get-food/index.html', 'give-food/index.html', 'stories/index.html']) expect(published).toContain(page)
  }, 300_000)

  it('refuses an unknown kit and leaves nothing behind when the content step fails', async () => {
    await expect(provisionFromKit(install, pool, target.dir, { kit: 'nope', slug: 'nope', adminIdentityId: target.people.admin.id })).rejects.toThrow(/Kits: riverside, lumenvale, haven, ledger, atelier, gather/)
    expect(install.prepare("SELECT 1 FROM sites WHERE slug = 'nope'").get()).toBeUndefined()

    vi.spyOn(kitsApply, 'applyKit').mockRejectedValueOnce(new Error('disk full'))
    await expect(provisionFromKit(install, pool, target.dir, { kit: 'riverside', slug: 'pantry', adminIdentityId: target.people.admin.id })).rejects.toThrow('disk full')
    const row = install.prepare("SELECT id, status FROM sites WHERE slug = 'pantry'").get() as { id: string; status: string }
    expect(row.status).toBe('deleted')
    expect(existsSync(v2SitePaths(target.dir, row.id).root)).toBe(false)
  })

  it('provisions Ledger when the working directory is not the repo', async () => {
    const previous = process.cwd()
    const away = mkdtempSync(join(tmpdir(), 'sb-kit-cwd-'))
    process.chdir(away)
    try {
      expect(appRoot()).not.toBe(away)
      expect(existsSync(join(appRoot(), 'scripts/demo-media/ledger/office.webp'))).toBe(true)
      const { siteId, slug } = await provisionFromKit(install, pool, target.dir, {
        kit: 'ledger',
        slug: 'ledger',
        adminIdentityId: target.people.admin.id,
        rootDomain: 'skewstone.example',
      })
      expect(slug).toBe('ledger')
      const site = install.prepare('SELECT status FROM sites WHERE id = ?').get(siteId) as { status: string }
      expect(site.status).toBe('active')
      const paths = v2SitePaths(target.dir, siteId)
      const originals = join(paths.media, 'originals')
      const names = readdirSync(originals)
      expect(names.length).toBeGreaterThan(0)
      for (const name of names) expect(statSync(join(originals, name)).size).toBeGreaterThan(0)
      expect(names.some((name) => name.endsWith('.webp'))).toBe(true)
      const release = readlinkSync(join(paths.root, 'current'))
      const html = readFileSync(join(paths.root, release, 'index.html'), 'utf8')
      expect(html).toContain('/media/')
    } finally {
      process.chdir(previous)
    }
  }, 300_000)
})
