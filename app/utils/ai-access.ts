// AI access (tokens that belong to a person): the setup snippet, kept out of the .vue file so it tests.
import { currentSiteSlug } from './site-scope'

/**
 * The MCP address the builder shows. One site keeps /agent/mcp. Several sites name the site in the page, or the
 * first site when the page has no slug (`slugWhenPlain`). /agent/s/<slug>/mcp is the address to give a connector.
 */
export function mcpUrl(origin: string, pathname: string, slugWhenPlain: string | null = null): string {
  const slug = currentSiteSlug(pathname) ?? slugWhenPlain
  return `${origin}${slug ? `/agent/s/${slug}/mcp` : '/agent/mcp'}`
}

/** The slug to pass as `slugWhenPlain`: none on one site. Several sites use the page's last site, else the first site. */
export function snippetSiteSlug(pathname: string, sites: { slug: string; legacy: boolean }[], alias: string | null = null): string | null {
  if (currentSiteSlug(pathname) || sites.length < 2) return null
  if (alias && sites.some((s) => s.slug === alias)) return alias
  return sites.find((s) => s.legacy)?.slug ?? sites[0]?.slug ?? null
}

/** One line for Claude Code. The secret is only ever in memory and on screen, once. */
export function claudeSnippet(url: string, secret: string): string {
  return `claude mcp add --transport http skewstone ${url} --header "Authorization: Bearer ${secret}"`
}
