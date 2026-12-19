// The site switcher stays hidden while the person can open fewer than two sites. With several sites, opening a site
// uses /s/<slug> so the session remembers it. A plain path (/pages) is the short address: the last site, or the
// landing site, and only stays put when that site is the first one.

export function showSiteSwitcher(count: number): boolean {
  return count >= 2
}

export function siteHomePath(count: number, site: { slug: string }): string {
  if (count < 2) return '/pages'
  return `/s/${site.slug}/pages`
}

/** Where a plain builder path should go, or null to stay. `fullPath` includes its query. */
export function plainPathTarget(fullPath: string, hasSiteParam: boolean, sites: { slug: string; legacy: boolean }[], alias: string | null, landing: string | null): string | null {
  if (hasSiteParam || sites.length < 2) return null
  const path = fullPath.split('?')[0] ?? fullPath
  if (path === '/global' || path.startsWith('/global/')) return null
  const start = sites.find((s) => s.slug === (alias ?? landing))
  if (!start || start.legacy) return null
  const base = `/s/${start.slug}`
  return `${base}${fullPath === '/' ? '/pages' : fullPath}`
}
