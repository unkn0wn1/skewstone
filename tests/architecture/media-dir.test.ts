// upload_media writes into the folder on the context. A demo sandbox context resolves to that sandbox's folder.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { users } from '../../server/db/schema'
import { openSiteWithInstall } from '../../server/services/install-db'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { createUser } from '../../server/services/auth'
import { guiPrincipal, invoke } from '../../server/services/agent/operations'
import { closeDemoSandboxes, openOrMint, runInSandbox, writeGoldenChecksum } from '../../server/services/demo-sandbox'
import { legacySitePaths, mediaDirOf } from '../../server/services/multisite/site-paths'
import { createPage } from '../../server/services/pages'
import { STARTER_TEMPLATES } from '../../server/services/seed-data'
import { createSite } from '../../server/services/site'
import { createTemplate } from '../../server/services/templates'
import { mediaDir, useServiceCtx } from '../../server/utils/state'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { setup } from '../helpers'

const REASON = 'The owner asked for this.'
const roots: string[] = []

function scratch(): string {
  const dir = join(tmpdir(), `sb-media-dir-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  mkdirSync(dir, { recursive: true })
  roots.push(dir)
  return dir
}

function rmTree(dir: string) {
  if (!existsSync(dir)) return
  spawnSync('chmod', ['-R', 'u+w', dir])
  rmSync(dir, { recursive: true, force: true })
}

function withEnv(values: Record<string, string | undefined>, fn: () => void) {
  const previous = new Map<string, string | undefined>()
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key])
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    fn()
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

/** A one-page golden, enough to mint a sandbox. The full charity snapshot is a separate test. */
function writeTinyGolden(root: string) {
  const golden = join(root, 'golden')
  mkdirSync(join(golden, 'media'), { recursive: true })
  mkdirSync(join(golden, 'site', 'releases', 'rel1'), { recursive: true })
  writeFileSync(join(golden, 'site', 'releases', 'rel1', 'index.html'), '<title>Tiny</title>\n')
  symlinkSync(join('releases', 'rel1'), join(golden, 'site', 'current'))
  const { db, sqlite, install } = openSiteWithInstall(join(golden, 'sitebuilder.db'), loadMigrationsFromDir())
  const registry = createDefaultRegistry()
  const now = () => new Date('2026-11-24T00:00:00Z')
  const siteId = createSite({ db, registry, now }, { name: 'Tiny pantry' })
  const ctx = { db, siteId, registry, now }
  const { user } = createUser(ctx, { email: 'tiny@example.org', name: 'Tiny', role: 'admin', password: 'a-long-test-password' })
  for (const [key, rules] of Object.entries(STARTER_TEMPLATES)) createTemplate(ctx, key, rules, user.id)
  createPage(ctx, { id: user.id, role: 'admin', isOperator: false }, { title: 'Fresh food', template: 'standard', slug: 'home' })
  install.pragma('wal_checkpoint(TRUNCATE)')
  install.close()
  for (const end of ['-wal', '-shm']) rmSync(join(golden, `install.db${end}`), { force: true })
  sqlite.pragma('wal_checkpoint(TRUNCATE)')
  sqlite.close()
  rmSync(join(golden, 'sitebuilder.db-wal'), { force: true })
  rmSync(join(golden, 'sitebuilder.db-shm'), { force: true })
  writeGoldenChecksum(golden)
}

async function png() {
  return sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 12, g: 80, b: 40 } } }).png().toBuffer()
}

type Saved = { results: { status: string; error?: string; media?: { media_id: string } }[] }

function originalsHolding(dir: string, mediaId: string): boolean {
  const originals = join(dir, 'originals')
  return existsSync(originals) && readdirSync(originals).some((name) => name.startsWith(mediaId))
}

afterEach(() => {
  closeDemoSandboxes()
  vi.unstubAllEnvs()
  for (const dir of roots.splice(0)) rmTree(dir)
})

describe('media folder', () => {
  it('writes an upload into the media folder carried on the context', async () => {
    const dir = scratch()
    const s = setup()
    s.ctx.paths = { db: s.ctx.paths?.db ?? ':memory:', media: dir, root: s.ctx.paths?.root ?? dir }
    expect(mediaDirOf(s.ctx)).toBe(dir)
    expect(mediaDir(s.ctx)).toBe(dir)
    const saved = (await invoke(s.ctx, guiPrincipal(s.editor), 'upload_media', {
      files: [{ filename: 'spot.png', data_base64: (await png()).toString('base64'), alt: 'A green spot.' }],
      reason: REASON,
    })) as Saved
    expect(saved.results[0]?.status).toBe('done')
    const mediaId = saved.results[0]?.media?.media_id
    expect(mediaId).toBeTruthy()
    expect(originalsHolding(dir, mediaId!)).toBe(true)
    expect(originalsHolding(join('.data', 'media'), mediaId!)).toBe(false)
    s.sqlite.close()
  })

  it('resolves a demo sandbox to that sandbox media folder for both doors', async () => {
    const root = scratch()
    vi.stubEnv('SITEBUILDER_DEMO_ROOT', root)
    writeTinyGolden(root)
    const minted = openOrMint(null)
    expect(minted.ok).toBe(true)
    if (!minted.ok) throw new Error('sandbox was not minted')
    const sandbox = minted.sandbox
    await runInSandbox(sandbox, async () => {
      const ctx = useServiceCtx()
      expect(ctx.paths).toEqual({ db: sandbox.dbPath, media: sandbox.mediaPath, root: sandbox.sitePath })
      expect(mediaDirOf(ctx)).toBe(sandbox.mediaPath)
      expect(mediaDir(ctx)).toBe(sandbox.mediaPath)
      expect(mediaDir()).toBe(sandbox.mediaPath)
      const user = ctx.db.select({ id: users.id }).from(users).where(eq(users.email, 'tiny@example.org')).get()
      expect(user).toBeTruthy()
      const saved = (await invoke(ctx, guiPrincipal({ id: user!.id, role: 'admin', isOperator: false }), 'upload_media', {
        files: [{ filename: 'spot.png', data_base64: (await png()).toString('base64'), alt: 'A green spot.' }],
        reason: REASON,
      })) as Saved
      expect(saved.results[0]?.status).toBe('done')
      const mediaId = saved.results[0]?.media?.media_id
      expect(mediaId).toBeTruthy()
      expect(originalsHolding(sandbox.mediaPath, mediaId!)).toBe(true)
    })
  })

  it('uses the legacy folder when a context has no paths', () => {
    const dir = scratch()
    const dbFile = join(dir, 'site.db')
    withEnv({ SITEBUILDER_DB_PATH: dbFile, SITEBUILDER_MEDIA_DIR: undefined }, () => {
      const folder = join(dir, 'media')
      expect(mediaDirOf({})).toBe(folder)
      expect(mediaDirOf({})).toBe(legacySitePaths(dbFile).media)
    })
  })
})
