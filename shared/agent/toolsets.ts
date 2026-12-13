// Tool groups for the MCP door (2 Dec 2026). Groups decide which schemas tools/list may show; with a signed-in token
// the list is also role- and deny-filtered (same canCallOperation as list_ops / load_tools). Invoke always re-checks.
// REST and OpenAPI still document every tool. A named list in the address (/agent/mcp?tools=content,site_admin)
// registers those schemas as native tools, because the server does not send tools/list_changed. Default (no ?tools=)
// is the core discovery set (11 Dec 2026). There is no ?tools=all (13 Dec 2026): call_tool runs any tool by name.

export const TOOL_GROUPS = ['content', 'site_admin', 'design', 'plugins', 'site_ops'] as const
export type ToolGroup = (typeof TOOL_GROUPS)[number]

/** Legacy: what used to be the default before cheap discovery. Still used when ?tools=content (or other groups) is set. */
export const DEFAULT_TOOL_GROUPS: readonly ToolGroup[] = ['content']

/** Names in the default MCP tools/list (full schemas). Role-filtered index is list_ops. */
export const CORE_MCP_TOOL_NAMES = ['get_site', 'list_ops', 'describe_op'] as const

export const TOOL_GROUP_LABELS: Record<ToolGroup, string> = {
  content: 'Read the site and draft, publish and undo changes to pages, menus, banner, header, footer and media.',
  site_admin: 'Settings and domain, secrets (write-only), AI personality, alerts, mail, users and roles, agent tokens, audit log, memory, backups and job status, and operator status.',
  design: 'Brand, theme and site-wide CSS (draft and publish), and page types.',
  plugins: 'List, install, turn on or off, configure and remove plugins.',
  site_ops: 'Redirects, embeds, delete, restore and unpublish pages, page versions, delete media, new menus and banners, releases and whole-site rollback.',
}

/** Which group a site-management tool belongs to, by its rule action. Tools without one are content. */
export const MANAGE_ACTION_GROUP: Record<string, ToolGroup> = {
  manage_settings: 'site_admin',
  manage_users: 'site_admin',
  manage_tokens: 'site_admin',
  read_audit: 'site_admin',
  manage_memory: 'site_admin',
  manage_backups: 'site_admin',
  operator: 'site_admin',
  manage_brand: 'design',
  manage_plugins: 'plugins',
  manage_redirects: 'site_ops',
  manage_embeds: 'site_ops',
  manage_pages: 'site_ops',
  manage_media: 'site_ops',
  rollback_site: 'site_ops',
}

export const isToolGroup = (s: string): s is ToolGroup => (TOOL_GROUPS as readonly string[]).includes(s)

export type ToolListSelection =
  | { mode: 'core'; groups: readonly ToolGroup[]; unknown: string[] }
  | { mode: 'groups'; groups: ToolGroup[]; unknown: string[] }

function toolQueryNames(raw: unknown): string[] {
  const text = Array.isArray(raw) ? raw.join(',') : typeof raw === 'string' ? raw : ''
  return text.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)
}

/**
 * `all` used to mean every schema in tools/list. It is not a group. The HTTP door rejects it, so a client
 * does not silently get the content list under that address.
 */
export function requestsEveryTool(raw: unknown): boolean {
  return toolQueryNames(raw).includes('all')
}

/**
 * Read the `tools` value from the MCP address. Empty means the core discovery set. Unknown names are
 * returned so the caller can say so; the known ones still apply. Naming any group includes "content"
 * as well (same as before), so site_admin alone still lists content tools. The word "all" is an unknown
 * name here; the route refuses the request before this runs.
 */
export function parseToolGroups(raw: unknown): ToolListSelection {
  const names = toolQueryNames(raw)
  if (!names.length) return { mode: 'core', groups: [], unknown: [] }
  const groups = new Set<ToolGroup>(DEFAULT_TOOL_GROUPS)
  const unknown: string[] = []
  for (const n of names) {
    if (isToolGroup(n)) groups.add(n)
    else unknown.push(n)
  }
  return { mode: 'groups', groups: TOOL_GROUPS.filter((g) => groups.has(g)), unknown }
}
