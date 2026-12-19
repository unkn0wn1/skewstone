import type Database from 'better-sqlite3'
import { activeSites, siteBySlug } from '../site-pool'
import { issuerOrigin } from './issuer'

export interface McpResource {
  resource: string
  siteId: string
  slug: string
  name: string
}

function originOf(): string | null {
  return issuerOrigin()
}

function rowName(install: Database.Database, id: string, fallback: string): string {
  const row = install.prepare('SELECT name FROM sites WHERE id = ?').get(id) as { name: string } | undefined
  return row?.name ?? fallback
}

/** Every MCP address this install will advertise. The short address is included only for the one active site. */
export function mcpResources(install: Database.Database, origin = originOf()): McpResource[] {
  if (!origin) return []
  const sites = activeSites(install)
  const named = sites.map((site) => ({
    resource: `${origin}/agent/s/${site.slug}/mcp`,
    siteId: site.id,
    slug: site.slug,
    name: rowName(install, site.id, site.slug),
  }))
  if (sites.length === 1) {
    const only = named[0]!
    named.push({ ...only, resource: `${origin}/agent/mcp` })
  }
  return named
}

export function resourceMatch(install: Database.Database, resource: string): McpResource | null {
  const trimmed = resource.split('#')[0]?.replace(/\/$/, '') ?? ''
  return mcpResources(install).find((item) => item.resource === trimmed) ?? null
}

export function siteStillThere(install: Database.Database, slug: string): boolean {
  return !!siteBySlug(install, slug)
}
