// Adding a kit to the list adds its pages to the quality manifest. The workflow does not name them.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SITE_KITS, siteKitSchema } from '../shared/kits'
import { expandKitPages } from '../shared/kits/expand'
import {
  SITE_QUALITY_BUILT,
  SITE_QUALITY_PORT,
  publishedPath,
  readSiteQualityManifest,
  siteQualityManifest,
  writeSiteQualityManifest,
} from '../scripts/site-quality-manifest'

function pagesOf(key: string) {
  const kit = Object.values(SITE_KITS).find((entry) => entry.key === key)
  if (!kit) throw new Error(`missing ${key}`)
  return expandKitPages(kit, SITE_QUALITY_BUILT).map((page) => publishedPath(page.path))
}

describe('site quality manifest', () => {
  it('takes starter pages from the kit, and keeps the demo samples the job already checks', () => {
    const manifest = siteQualityManifest(Object.values(SITE_KITS))
    const starters = Object.values(SITE_KITS)
      .map((kit) => kit.key)
      .filter((key) => key !== 'riverside' && key !== 'lumenvale')
    expect(manifest.map((site) => site.kit)).toEqual(['riverside', 'lumenvale', ...starters])
    manifest.forEach((site, index) => expect(site.origin).toBe(`http://127.0.0.1:${SITE_QUALITY_PORT + index}`))

    const riverside = manifest.find((site) => site.kit === 'riverside')
    expect(riverside?.paths).toEqual(pagesOf('riverside'))
    expect(riverside?.paths).toEqual(['/', '/about/', '/get-food/', '/give-food/', '/stories/'])
    expect(riverside?.lighthouse).toEqual(['/', '/about/', '/give-food/', '/stories/'])

    const lumenvale = manifest.find((site) => site.kit === 'lumenvale')
    expect(lumenvale?.paths).toEqual(['/', '/about/', '/services/', '/news/', '/news/harbour-district-heat-network/', '/contact/'])
    expect(lumenvale?.lighthouse).toEqual([])

    for (const key of starters) {
      const site = manifest.find((entry) => entry.kit === key)
      const paths = pagesOf(key)
      expect(site?.paths).toEqual(paths)
      expect(site?.lighthouse).toEqual(paths)
    }
  })

  it('adds a kit’s pages, on their own port, when that kit is added to the list', () => {
    const raw = structuredClone(SITE_KITS.gather)
    raw.key = 'field'
    const hire = raw.content.pages.find((page) => page.path === '/hire')
    if (!hire) throw new Error('gather has no /hire page')
    hire.path = '/rooms'
    const field = siteKitSchema.parse(raw)

    const before = siteQualityManifest(Object.values(SITE_KITS))
    const after = siteQualityManifest([...Object.values(SITE_KITS), field])
    expect(after).toHaveLength(before.length + 1)

    const added = after.find((site) => site.kit === 'field')
    const paths = expandKitPages(field, SITE_QUALITY_BUILT).map((page) => publishedPath(page.path))
    expect(added?.paths).toEqual(paths)
    expect(added?.paths).toContain('/rooms/')
    expect(added?.lighthouse).toEqual(paths)
    expect(added?.origin).toBe(`http://127.0.0.1:${SITE_QUALITY_PORT + before.length}`)

    for (const site of before) {
      const kept = after.find((entry) => entry.kit === site.kit)
      expect(kept?.paths).toEqual(site.paths)
      expect(kept?.lighthouse).toEqual(site.lighthouse)
      expect(kept?.origin).toBe(site.origin)
    }
  })

  it('round-trips an empty lighthouse list', () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-quality-'))
    const file = join(dir, 'manifest.json')
    const sites = siteQualityManifest(Object.values(SITE_KITS))
    writeSiteQualityManifest(file, sites)
    try {
      const read = readSiteQualityManifest(file)
      expect(read.find((site) => site.kit === 'lumenvale')?.lighthouse).toEqual([])
      expect(read.find((site) => site.kit === 'haven')?.lighthouse).toEqual(read.find((site) => site.kit === 'haven')?.paths)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
