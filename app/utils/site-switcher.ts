// The site switcher stays hidden while the person can open fewer than two sites. With several sites, opening a site
// uses /s/<slug> so the session remembers it. A plain path (/pages) is the short address: the last site, or the
// landing site, and only stays put when that site is the first one.
import { workspaceHomePath, type WorkspaceMode } from './workspace-mode'

export function showSiteSwitcher(count: number): boolean {
  return count >= 2
}

export function siteHomePath(count: number, site: { slug: string }, mode: WorkspaceMode = 'classic'): string {
  return workspaceHomePath(mode, count < 2 ? null : site.slug)
}

/** Global is install-wide and has no /s/<slug> route. */
function isGlobalPath(fullPath: string): boolean {
  const path = fullPath.split('?')[0] ?? fullPath
  return path === '/global' || path.startsWith('/global/')
}

/** Where a plain link followed from /s/<slug>/… should go to stay on that site, or null to stay. */
export function stayOnSiteTarget(fromSite: string | null, toHasSite: boolean, fullPath: string): string | null {
  if (!fromSite || toHasSite || isGlobalPath(fullPath)) return null
  const path = fullPath.split('?')[0] ?? fullPath
  if (path === '/login' || path === '/invite') return null
  return `/s/${fromSite}${fullPath}`
}

/** Where a plain builder path should go, or null to stay. `fullPath` includes its query. */
export function plainPathTarget(
  fullPath: string,
  hasSiteParam: boolean,
  sites: { slug: string; legacy: boolean }[],
  alias: string | null,
  landing: string | null,
  mode: WorkspaceMode = 'classic',
): string | null {
  if (hasSiteParam || sites.length < 2) return null
  if (isGlobalPath(fullPath)) return null
  const start = sites.find((s) => s.slug === (alias ?? landing))
  if (!start || start.legacy) return null
  if (fullPath === '/') return workspaceHomePath(mode, start.slug)
  return `/s/${start.slug}${fullPath}`
}
