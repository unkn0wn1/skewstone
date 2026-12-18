// upload_media writes into the folder on the context. A demo sandbox context resolves to that sandbox's folder.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { users } from '../../server/db/schema'
import { hashPassword } from '../../server/services/auth'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { guiPrincipal, invoke } from '../../server/services/agent/operations'
import { closeDemoSandboxes, openOrMint, runInSandbox, writeGoldenChecksum } from '../../server/services/demo-sandbox'
import { openInstallDb } from '../../server/services/multisite/phase1'
import { legacySitePaths, mediaDirOf, v2SitePaths } from '../../server/services/multisite/site-paths'
import { provisionSite } from '../../server/services/multisite/sites'
import { setMultisite } from '../../server/services/multisite/state'
import { createPage } from '../../server/services/pages'
import { SitePool } from '../../server/services/site-pool'
import { mediaDir, useServiceCtx } from '../../server/utils/state'
import { newId } from '../../shared/ids'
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

/** A one-page golden, enough to mint a sandbox. The full charity snapshot is a separate test. */
function writeTinyGolden(root: string) {
  const golden = join(root, 'golden')
  mkdirSync(golden, { recursive: true })
  const now = () => new Date('2026-11-24T00:00:00Z')
  const install = openInstallDb(join(golden, 'install.db'))
  const userId = newId('user', now().getTime())
  install.prepare("INSERT INTO identities (id, email, name, password_hash, status, platform_operator, created_at, last_login_at) VALUES (?, ?, 'Tiny', ?, 'active', 0, ?, NULL)").run(userId, 'tiny@example.org', hashPassword('a-long-test-password'), now().toISOString())
  const pool = new SitePool({ cap: 2, dataRoot: golden, migrations: loadMigrationsFromDir, install, opened: () => null })
  setMultisite({ install, pool, dataRoot: golden, rootDomain: null })
  const made = provisionSite(install, pool, golden, { name: 'Tiny pantry', slug: 'tiny', adminIdentityId: userId }, { now })
  const paths = v2SitePaths(golden, made.siteId)
  const rt = pool.get({ id: made.siteId, slug: made.slug, storageRef: 'v2', status: 'active' })
  createPage(rt.ctx(now), { id: userId, role: 'admin', isOperator: false }, { title: 'Fresh food', template: 'standard', slug: 'home' })
  mkdirSync(join(paths.root, 'releases', 'rel1'), { recursive: true })
  writeFileSync(join(paths.root, 'releases', 'rel1', 'index.html'), '<title>Tiny</title>\n')
  symlinkSync(join('releases', 'rel1'), join(paths.root, 'current'))
  rt.handle.sqlite.pragma('wal_checkpoint(TRUNCATE)')
  pool.closeAll()
  install.pragma('wal_checkpoint(TRUNCATE)')
  install.close()
  setMultisite(null)
  for (const end of ['-wal', '-shm']) rmSync(join(golden, `install.db${end}`), { force: true })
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

  it('falls back to the same folder for every caller when a context has no paths', () => {
    expect(mediaDirOf({})).toBe(mediaDir({}))
    expect(mediaDirOf()).toBe(mediaDir())
    expect(mediaDirOf({})).toBe(legacySitePaths(':memory:').media)
  })
})
