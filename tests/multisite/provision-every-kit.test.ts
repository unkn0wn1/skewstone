// Every kit in the registry can create a site. Settings, Sites and a token both call createSiteAs, which calls
// provisionFromKit. The working directory is not the repo: kit photos are not read from the process cwd.
import { existsSync, mkdtempSync, readlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { pages } from '../../server/db/schema'
import * as kitsApply from '../../server/services/kits/apply'
import * as publishNow from '../../server/services/publish-now'
import { AppError } from '../../server/services/errors'
import { syncInstallFromSite } from '../../server/services/multisite/phase1'
import { v2SitePaths } from '../../server/services/multisite/site-paths'
import { provisionFromKit } from '../../server/services/multisite/site-templates'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { SITE_KITS } from '../../shared/kits'
import { singleSiteFixture, type SiteFixture } from './fixture'

const repo = join(dirname(fileURLToPath(import.meta.url)), '../..')

let target: SiteFixture
let install: SiteFixture['install']
let pool: SitePool
let previousCwd: string

beforeEach(() => {
  previousCwd = process.cwd()
  process.chdir(mkdtempSync(join(tmpdir(), 'sb-kit-cwd-')))
  target = singleSiteFixture()
  install = target.install
  syncInstallFromSite(target.handle.sqlite, install)
  const legacy = new SiteRuntime(target.ctx.siteId, { root: target.dir, db: target.path, media: join(target.dir, 'media') }, target.handle, createDefaultRegistry())
  pool = new SitePool({ cap: 12, dataRoot: target.dir, migrations: loadMigrationsFromDir, install, legacy: () => legacy })
})

afterEach(() => {
  vi.restoreAllMocks()
  pool.closeAll()
  install.close()
  target.close()
  process.chdir(previousCwd)
})

describe('provision every kit', () => {
  it('creates an active site from every kit, with every page published', async () => {
    expect(process.cwd()).not.toBe(repo)
    for (const key of Object.keys(SITE_KITS)) {
      const { siteId, slug, drafts } = await provisionFromKit(install, pool, target.dir, {
        kit: key,
        slug: key,
        adminIdentityId: target.people.admin.id,
        rootDomain: 'skewstone.example',
      })
      expect(slug, key).toBe(key)
      expect(drafts, key).toEqual([])
      const site = install.prepare('SELECT status FROM sites WHERE id = ?').get(siteId) as { status: string }
      expect(site.status, key).toBe('active')
      const rows = pool.get({ id: siteId, slug, storageRef: 'v2', status: 'active' }).ctx().db.select({
        published: pages.publishedVersionId,
      }).from(pages).all()
      expect(rows.length, key).toBeGreaterThan(0)
      expect(rows.every((row) => row.published), key).toBe(true)
      const release = readlinkSync(join(v2SitePaths(target.dir, siteId).root, 'current'))
      expect(existsSync(join(v2SitePaths(target.dir, siteId).root, release, 'index.html')), key).toBe(true)
      const audit = install.prepare("SELECT detail FROM audit_events WHERE site_id = ? AND action = 'site.kit_applied'").get(siteId) as { detail: string }
      expect(JSON.parse(audit.detail), key).toEqual({ kit: key, content: true })
    }
  }, 600_000)

  it('leaves a page that fails a blocking check as a draft and publishes the rest', async () => {
    const real = publishNow.publishPage
    let held = false
    vi.spyOn(publishNow, 'publishPage').mockImplementation((ctx, actor, pageId, how) => {
      if (!held) {
        held = true
        throw new AppError('validation_failed', 'Fix these before publishing.', [
          { path: 'blocks.0.props.items.0.value', message: 'This looks like placeholder text. Replace it before publishing.' },
        ])
      }
      return real(ctx, actor, pageId, how)
    })
    const { siteId, slug, drafts } = await provisionFromKit(install, pool, target.dir, {
      kit: 'ledger',
      slug: 'ledger',
      adminIdentityId: target.people.admin.id,
      rootDomain: 'skewstone.example',
    })
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({
      path: '/',
      checks: [{ path: 'blocks.0.props.items.0.value', message: 'This looks like placeholder text. Replace it before publishing.' }],
    })
    expect(drafts[0]!.pageId).toBeTruthy()
    expect(drafts[0]!.title).toBeTruthy()
    const site = install.prepare('SELECT status FROM sites WHERE id = ?').get(siteId) as { status: string }
    expect(site.status).toBe('active')
    const rows = pool.get({ id: siteId, slug, storageRef: 'v2', status: 'active' }).ctx().db.select({
      path: pages.path,
      state: pages.workflowState,
      published: pages.publishedVersionId,
    }).from(pages).all()
    const home = rows.find((row) => row.path === '/')
    expect(home).toMatchObject({ state: 'draft', published: null })
    expect(rows.some((row) => row.path !== '/' && row.published)).toBe(true)
    const audit = install.prepare("SELECT detail FROM audit_events WHERE site_id = ? AND action = 'site.kit_applied'").get(siteId) as { detail: string }
    expect(JSON.parse(audit.detail).drafts).toEqual(drafts)
  }, 300_000)

  it('a failed create names the problem and keeps nothing', async () => {
    vi.spyOn(kitsApply, 'applyKit').mockRejectedValueOnce(new Error('disk full'))
    await expect(provisionFromKit(install, pool, target.dir, {
      kit: 'ledger',
      slug: 'ledger',
      adminIdentityId: target.people.admin.id,
    })).rejects.toMatchObject({
      code: 'validation_failed',
      message: 'The ledger site was not created. disk full. Nothing from this attempt was kept.',
    })
    const row = install.prepare("SELECT id, status FROM sites WHERE slug = 'ledger'").get() as { id: string; status: string }
    expect(row.status).toBe('deleted')
    expect(existsSync(v2SitePaths(target.dir, row.id).root)).toBe(false)
  })

  it('a bare publish failure is rewritten so the message names the check', async () => {
    vi.spyOn(kitsApply, 'applyKit').mockRejectedValueOnce(new AppError('validation_failed', 'Fix these before publishing.', [
      { path: 'blocks.0.props.items.0.value', message: 'This looks like placeholder text. Replace it before publishing.' },
    ]))
    const error = await provisionFromKit(install, pool, target.dir, {
      kit: 'haven',
      slug: 'haven',
      adminIdentityId: target.people.admin.id,
    }).then(() => null, (caught: unknown) => caught)
    expect(error).toBeInstanceOf(AppError)
    const failed = error as AppError
    expect(failed.code).toBe('validation_failed')
    expect(failed.status).toBe(400)
    expect(failed.message).toContain('The haven site was not created.')
    expect(failed.message).toContain('This looks like placeholder text. Replace it before publishing.')
    expect(failed.message).not.toBe('Fix these before publishing.')
    expect(failed.fields?.[0]).toMatchObject({ path: 'blocks.0.props.items.0.value' })
    const row = install.prepare("SELECT status FROM sites WHERE slug = 'haven'").get() as { status: string }
    expect(row.status).toBe('deleted')
  })
})
