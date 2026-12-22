// Role- and deny-filtered discovery for gateway ops: list_ops / describe_op (ADR 0018 middle tier).
// Filters use the same can() + unscoped deny rules as invoke; listing is still not a grant — invoke re-checks.
import { can, type Action } from '../../../shared/roles'
import { isManageAction, manageDenial, type AgentAction, type AgentRule, type ManageAction } from '../../../shared/agent/rules'
import { CORE_MCP_TOOL_NAMES, MANAGE_ACTION_GROUP, type ToolGroup } from '../../../shared/agent/toolsets'
import { tokenRules, type SignedInAgent } from './tokens'
import { appConnectionCannotMint } from '../oauth/token-rules'
import type { Operation, OperationLevel } from './operations'
import type { ActingAs } from '../context'

/** @deprecated Prefer CORE_MCP_TOOL_NAMES from shared/agent/toolsets. */
export const CORE_MCP_TOOLS = CORE_MCP_TOOL_NAMES
export type CoreMcpTool = (typeof CORE_MCP_TOOL_NAMES)[number]

const MANAGE_DEFAULT_RIGHT: Record<ManageAction, Action> = {
  manage_settings: 'settings.manage',
  manage_users: 'users.manage',
  manage_tokens: 'settings.manage',
  read_audit: 'audit.read',
  manage_memory: 'memory.site',
  manage_backups: 'backups.manage',
  operator: 'system.read',
  manage_brand: 'brand.edit',
  manage_plugins: 'plugin.configure',
  manage_redirects: 'redirect.manage',
  manage_embeds: 'embed.manage',
  manage_pages: 'page.edit',
  manage_media: 'media.delete',
  rollback_site: 'site.rollback',
}

/** Per-op overrides when the ManageAction default is wrong (matches need()/core services). null = no can() gate for listing. */
const RIGHT_OVERRIDE: Record<string, Action | null> = {
  write_secret: 'secrets.write',
  schedule_page_unpublish: 'page.unpublish',
  get_brand: 'page.read',
  get_page_type: 'template.read',
  define_page_type: 'template.edit',
  update_page_type: 'template.edit',
  publish_page_type: 'template.edit',
  make_page_type_live: 'template.edit',
  set_component_style: 'template.edit',
  list_plugin_repository: 'plugin.install',
  scaffold_plugin: 'plugin.install',
  validate_plugin: 'plugin.install',
  install_plugin: 'plugin.install',
  install_plugin_from_repository: 'plugin.install',
  set_plugin_enabled: 'plugin.install',
  remove_plugin: 'plugin.install',
  remove_plugin_data: 'plugin.install',
  decide_plugin: 'plugin.install',
  list_embeds: 'embed.read',
  embed_screen: 'embed.read',
  create_embed: 'embed.manage',
  update_embed: 'embed.manage',
  list_templates: 'template.read',
  list_template_versions: 'template.read',
  list_component_styles: 'template.edit',
  install_plugin_archive: 'plugin.install',
  // Section picker for any signed-in person. The handler does not check a content role.
  plugin_catalog: null,
  // A person accepts their own user note. Site notes still need an admin, inside the handler.
  accept_memory: null,
  unpublish_page: 'page.unpublish',
  list_page_versions: 'page.read',
  // Bin Restore finds the delete snapshot by page id. undo_change only undoes a change the caller owns.
  restore_page_from_bin: 'page.restoreFromBin',
  add_site_part: 'sitePart.edit',
  add_menu_item: 'sitePart.content',
  remove_menu_item: 'sitePart.content',
  rename_menu_item: 'sitePart.content',
  set_menu_item_tile: 'sitePart.edit',
  set_banner: 'sitePart.content',
  set_footer: 'sitePart.content',
  set_header: 'sitePart.edit',
  edit_site_part: 'sitePart.content',
  list_releases: 'release.read',
  // User-scope memory and own jobs: callable without memory.site / admin.
  list_memory: null,
  add_memory: null,
  delete_memory: null,
  get_job: null,
  // Own bell rows. No role gate: the query is the signed-in person, same as the builder.
  list_notifications: null,
  // The brief is the owner's interview. The builder gates every brief read on page.edit, not page.read.
  get_page_brief: 'page.edit',
  list_ops: null,
  describe_op: null,
}

const CONTENT_ACTION_RIGHT: Record<string, Action> = {
  edit_text: 'page.edit',
  remove_link: 'page.edit',
  add_link: 'page.edit',
  edit_sections: 'page.edit',
  edit_css: 'block.css',
  edit_page_details: 'page.edit',
  create_page: 'page.edit',
  edit_menu: 'sitePart.content',
  edit_banner: 'sitePart.content',
  edit_header: 'sitePart.edit',
  edit_footer: 'sitePart.content',
  undo_change: 'page.edit',
}

/** The can() right that must pass for this op to appear in list_ops. null = no role gate (still draft-token + deny). */
export function operationRight(o: Operation): Action | null {
  if (o.name in RIGHT_OVERRIDE) return RIGHT_OVERRIDE[o.name]!
  if (o.action && isManageAction(o.action)) return MANAGE_DEFAULT_RIGHT[o.action]
  if (o.action && o.action in CONTENT_ACTION_RIGHT) return CONTENT_ACTION_RIGHT[o.action]!
  if (o.name === 'import_media' || o.name === 'upload_media' || o.name === 'import_kit_media' || o.name === 'set_alt_text' || o.name === 'set_media_focal_point' || o.name === 'approve_media_crop' || o.name === 'suggest_media_alt' || o.name === 'suggest_media_alt_batch') return 'media.upload'
  if (o.level === 'read') return 'page.read'
  if (o.level === 'decide' || o.level === 'draft') return 'page.edit'
  return 'page.edit'
}

function ruleIsScoped(r: AgentRule): boolean {
  return !!(r.targets.pageTemplates?.length || r.targets.pagePaths?.length || r.targets.siteParts?.length)
}

/** Unscoped deny for a content action (page-scoped denies still allow listing; target is unknown). */
export function contentDenialUnscoped(rules: AgentRule[], action: AgentAction): AgentRule | null {
  return rules.find((r) => r.result === 'deny' && !ruleIsScoped(r) && (r.actions === '*' || r.actions.includes(action))) ?? null
}

/** Unscoped deny of every write (actions: '*'). */
export function wildcardDenialUnscoped(rules: AgentRule[]): AgentRule | null {
  return rules.find((r) => r.result === 'deny' && !ruleIsScoped(r) && r.actions === '*') ?? null
}

export function toolGroupOf(o: Operation): ToolGroup {
  if (o.group) return o.group
  return (o.action && MANAGE_ACTION_GROUP[o.action]) || 'content'
}

/**
 * Would invoke allow this principal to call the op (role + token access + unscoped deny)?
 * Scoped page denies are not applied here — listing stays available; invoke still enforces them.
 */
export function canCallOperation(agent: SignedInAgent, o: Operation): boolean {
  if (appConnectionCannotMint(agent.token) && (o.name === 'create_token' || o.name === 'rotate_token')) return false
  if (o.level !== 'read' && agent.token.access !== 'draft') return false
  const right = operationRight(o)
  if (right !== null && !can(agent.actor, right)) return false
  const rules = tokenRules(agent.token)
  if (o.action && isManageAction(o.action)) {
    if (manageDenial(rules, o.action)) return false
  } else if (o.action && o.action !== 'any_edit') {
    if (contentDenialUnscoped(rules, o.action)) return false
  } else if (o.level !== 'read' && wildcardDenialUnscoped(rules)) {
    return false
  }
  return true
}

/** Role check only (operationRight + can): no token access, rate limits or deny rules. For chat, which has no token. */
export function canCallAsActor(actor: ActingAs, o: Operation): boolean {
  const right = operationRight(o)
  return right === null || can(actor, right)
}

export interface OpIndexEntry {
  name: string
  summary: string
  group: ToolGroup
  level: OperationLevel
}

export function listOpsFor(agent: SignedInAgent, operations: readonly Operation[], group?: ToolGroup): { ops: OpIndexEntry[]; total: number } {
  const ops = operations
    .filter((o) => !o.surfaces || o.surfaces.some((s) => s === 'mcp' || s === 'rest'))
    .filter((o) => canCallOperation(agent, o))
    .filter((o) => !group || toolGroupOf(o) === group)
    .map((o) => ({ name: o.name, summary: o.doc.summary, group: toolGroupOf(o), level: o.level }))
  return { ops, total: ops.length }
}
