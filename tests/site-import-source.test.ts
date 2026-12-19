import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openInstallDb } from '../server/services/multisite/phase1'
import { findImportCopy } from '../scripts/site-import-source'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  dirs.length = 0
})

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sb-import-src-'))
  dirs.push(dir)
  return dir
}

function writeV2(root: string, sites: { id: string; slug: string; status?: string }[]) {
  mkdirSync(join(root, 'sites'), { recursive: true })
  const install = openInstallDb(join(root, 'install.db'))
  for (const site of sites) {
    mkdirSync(join(root, 'sites', site.id), { recursive: true })
    writeFileSync(join(root, 'sites', site.id, 'site.db'), '')
    install
      .prepare(`INSERT INTO sites (id, slug, name, status, storage_ref, created_at) VALUES (?, ?, ?, ?, 'v2', '2026-12-01T00:00:00Z')`)
      .run(site.id, site.slug, site.slug, site.status ?? 'active')
  }
  install.close()
}

describe('findImportCopy', () => {
  it('opens a v2 copy from install.db and sites/<id>/site.db', () => {
    const root = temp()
    writeV2(root, [{ id: 'site_harbour1', slug: 'harbour' }])
    expect(findImportCopy(root)).toEqual({
      db: join(root, 'sites', 'site_harbour1', 'site.db'),
      media: join(root, 'sites', 'site_harbour1', 'media'),
      site: join(root, 'sites', 'site_harbour1'),
      install: join(root, 'install.db'),
    })
  })

  it('finds a v2 copy under data/', () => {
    const root = temp()
    writeV2(join(root, 'data'), [{ id: 'site_harbour1', slug: 'harbour' }])
    expect(findImportCopy(root).db).toBe(join(root, 'data', 'sites', 'site_harbour1', 'site.db'))
  })

  it('asks for --site when the copy has more than one site', () => {
    const root = temp()
    writeV2(root, [
      { id: 'site_harbour1', slug: 'harbour' },
      { id: 'site_mill0001', slug: 'mill' },
    ])
    expect(() => findImportCopy(root)).toThrow(/--site/)
    expect(findImportCopy(root, 'mill').db).toBe(join(root, 'sites', 'site_mill0001', 'site.db'))
  })

  it('still finds a pre-move sitebuilder.db', () => {
    const root = temp()
    mkdirSync(join(root, 'data'), { recursive: true })
    writeFileSync(join(root, 'data', 'sitebuilder.db'), '')
    expect(findImportCopy(root)).toEqual({
      db: join(root, 'data', 'sitebuilder.db'),
      media: join(root, 'media'),
      site: join(root, 'site'),
    })
  })
})
