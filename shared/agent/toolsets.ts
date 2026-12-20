// Tool groups label tools for list_ops and the reference (2 Dec 2026). They are not a connect-time
// registration. REST and OpenAPI still document every tool. Default tools/list (no tools query) is the
// core discovery set (11 Dec 2026). Any ?tools= value is refused (13 Dec 2026): call_tool runs any tool by name.

export const TOOL_GROUPS = ['content', 'site_admin', 'design', 'plugins', 'site_ops'] as const
export type ToolGroup = (typeof TOOL_GROUPS)[number]

/** Names in the default MCP tools/list (full schemas). Role-filtered index is list_ops. */
export const CORE_MCP_TOOL_NAMES = ['get_site', 'list_ops', 'describe_op'] as const

export const TOOL_GROUP_LABELS: Record<ToolGroup, string> = {
  content: 'Read the site and draft, publish and undo changes to pages, menus, banner, header, footer and media. Check a job you started.',
  site_admin: 'Settings and domain, secrets (write-only), AI personality, site voice, alerts, mail, users and roles, agent tokens, audit log, memory, operator status, and operator-only backups.',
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

/**
 * Any non-empty `tools` query. `all` and the old group names (`content`, `site_admin`, `design`,
 * `plugins`, `site_ops`) used to register schemas at connect time. No documented client config uses one.
 */
export function hasToolsQuery(raw: unknown): boolean {
  const text = Array.isArray(raw) ? raw.filter((part) => typeof part === 'string').join(',') : typeof raw === 'string' ? raw : ''
  return text.split(/[,\s]+/).some((part) => part.trim().length > 0)
}

/** Same next step as the old `?tools=all` refusal. One message for every non-empty value. */
export const TOOLS_QUERY_REFUSED =
  'There is no ?tools= connection, including ?tools=all and a group name. Omit the tools query. Call list_ops for names, describe_op for one schema, and call_tool to run a tool your client did not list.'
