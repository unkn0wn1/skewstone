// Pages for the published-site quality job. Paths come from the kit, not from a list in CI.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { expandKitPages } from '../shared/kits/expand'
import type { SiteKit } from '../shared/kits/schema'

/** News dates are not part of a path. The instant only fills labels that never become a URL. */
export const SITE_QUALITY_BUILT = new Date('2026-06-01T00:00:00.000Z')

/** First port. The next site takes the next port, so two kits cannot be given the same one. */
export const SITE_QUALITY_PORT = 4173

export const SITE_QUALITY_MANIFEST = '.data/site-quality/manifest.json'

/** The seeded golden. Not published again as a starter. */
const SEEDED_DEMO = 'riverside'
/** The default-theme site inside that golden. Axe only, as the job has always run it. */
const DEFAULT_THEME = 'lumenvale'

export type SiteQualitySite = {
  kit: string
  origin: string
  /** Pages axe checks. A trailing slash, so the URL matches the published index. */
  paths: string[]
  /**
   * Pages Lighthouse checks. Empty when this site is axe only.
   * The same as `paths` for a starter kit.
   */
  lighthouse: string[]
}

export function publishedPath(path: string): string {
  if (path === '/' || path === '') return '/'
  return `${path.replace(/\/$/, '')}/`
}

/**
 * Riverside's Lighthouse sample has always left out Get food; axe visits it.
 * The default-theme site is axe only, and its one article is the first news post.
 * Every other kit contributes every page it publishes.
 */
export function siteQualityPages(kit: SiteKit): { paths: string[]; lighthouse: string[] } {
  const pages = expandKitPages(kit, SITE_QUALITY_BUILT)
  if (kit.key === DEFAULT_THEME) {
    const first = kit.content.news?.posts[0]?.key
    const parent = kit.content.news?.article.parent
    const paths = pages
      .filter((page) => (page.key === first && page.parent === parent) || kit.content.pages.some((entry) => entry.key === page.key))
      .map((page) => publishedPath(page.path))
    return { paths, lighthouse: [] }
  }
  const paths = pages.map((page) => publishedPath(page.path))
  if (kit.key === SEEDED_DEMO) {
    const skip = new Set(pages.filter((page) => page.key === 'get-food').map((page) => publishedPath(page.path)))
    return { paths, lighthouse: paths.filter((path) => !skip.has(path)) }
  }
  return { paths, lighthouse: paths }
}

/** Seeded demo, then the default-theme site, then every other kit in the order given. */
export function siteQualityManifest(kits: readonly SiteKit[], port = SITE_QUALITY_PORT): SiteQualitySite[] {
  const seen = new Set<string>()
  for (const kit of kits) {
    if (seen.has(kit.key)) throw new Error(`Two kits are called ${kit.key}.`)
    seen.add(kit.key)
  }
  const byKey = new Map(kits.map((kit) => [kit.key, kit]))
  const ordered: SiteKit[] = []
  for (const key of [SEEDED_DEMO, DEFAULT_THEME]) {
    const kit = byKey.get(key)
    if (kit) ordered.push(kit)
  }
  for (const kit of kits) {
    if (kit.key === SEEDED_DEMO || kit.key === DEFAULT_THEME) continue
    ordered.push(kit)
  }
  return ordered.map((kit, index) => {
    const { paths, lighthouse } = siteQualityPages(kit)
    for (const path of lighthouse) {
      if (!paths.includes(path)) throw new Error(`${kit.key} lists ${path} for Lighthouse and not for axe.`)
    }
    return { kit: kit.key, origin: `http://127.0.0.1:${port + index}`, paths, lighthouse }
  })
}

export function writeSiteQualityManifest(file: string, sites: readonly SiteQualitySite[]): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(sites, null, 2)}\n`)
}

export function readSiteQualityManifest(file: string): SiteQualitySite[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new Error(`Site-quality manifest not found at ${file}. Run: npx tsx scripts/site-quality-serve.ts\n${message}`)
  }
  if (!Array.isArray(parsed)) throw new Error(`${file} is not a site-quality manifest.`)
  return parsed.map((entry) => {
    if (!entry || typeof entry !== 'object') throw new Error(`${file} has a site that is not an object.`)
    const site = entry as Partial<SiteQualitySite>
    if (typeof site.kit !== 'string' || typeof site.origin !== 'string' || !Array.isArray(site.paths) || !Array.isArray(site.lighthouse)) {
      throw new Error(`${file} is missing kit, origin, paths or lighthouse.`)
    }
    if (site.paths.some((path) => typeof path !== 'string') || site.lighthouse.some((path) => typeof path !== 'string')) {
      throw new Error(`${file} has a path that is not a string.`)
    }
    return { kit: site.kit, origin: site.origin, paths: site.paths, lighthouse: site.lighthouse }
  })
}
