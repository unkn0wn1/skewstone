// Site-management tools: everything a person can do in the builder that is not editing page content. Each one calls the
// same core service as the builder's own API, with the token owner's actor and the same `can` check, so an agent has
// exactly its owner's access (ADR 0005, amended 2 Dec 2026: full equality of tools). Only a deny rule the owner wrote
// can close an area to a token (invoke checks `manageDenial`). Secrets are write-only: nothing here returns one.
//
// Tokens act with their owner's full rights, minting included (Spencer, 7 Dec 2026): an admin or operator token can
// create_token and rotate_token, and gets the new secret back once, never above its own rights (services/agent/tokens.ts).
// An app connection cannot make or rotate tokens (Spencer, 19 Dec 2026). Ordinary bearer tokens keep minting.
// Not here, on purpose: restoring a backup (an offline command-line step for people too: `npm run backup -- restore`).
import { z } from 'zod'
import { CHANGE_STATUSES } from '../../../shared/changes'
import { ROLES_WITH_NONE, can, type Action } from '../../../shared/roles'
import type { ManageAction } from '../../../shared/agent/rules'
import type { ToolGroup } from '../../../shared/agent/toolsets'
import { agentRuleSchema } from '../../../shared/agent/rules'
import { mcpSnakeSchema } from '../../../shared/mcp-snake'
import { settingsPatchObject, stripRetiredSettings, type SettingsPatch } from '../../../shared/settings'
import { templateRulesSchema, type TemplateRules } from '../../../shared/templates'
import { limitsSchema, type RateLimits } from './tokens'
import type { AgentRule } from '../../../shared/agent/rules'
import { USER_SECRET_NAMES } from '../auth'
import { AppError, forbidden } from '../errors'
import type { ServiceCtx } from '../context'
import { getSettings, updateSettings } from '../settings'
import { SITE_VOICE_MAX_CHARS } from '../../../shared/site-voice'
import { PLUGIN_CSS_MAX_BYTES } from '../../../shared/plugins/limits'
import { SOUL_CHAR_LIMIT, SOUL_RAW_MAX } from '../../../shared/soul'
import { deleteMediaInput, reason } from './schemas'
import { getSiteVoice, saveSiteVoice } from '../site-voice'
import { getSoul, saveSoul } from '../soul'
import { approveSoulProposal, listSoulProposals, rejectSoulProposal } from '../soul-proposals'
import { writeSecret, listUsers, inviteAndNotify, listAudit, jobStatus, listBackups, startBackup } from '../site-admin'
import { updateUser } from '../users'
import { createAgentToken, listAgentTokens, revokeAgentToken, setAgentsPaused, TOKEN_DEFAULT_EXPIRY_DAYS, TOKEN_SITE_SCOPE_FIX, updateAgentToken } from './tokens'
import { usableOn } from './token-store'
import { regenerateAgentToken } from './user-tokens'
import { setWebhook, webhookView } from './webhook'
import { getBrand, listBrandVersions } from '../brand'
import { publishBrand, publishTemplate } from '../publish-now'
import { createTemplateDraft, editTemplate, getTemplate, listTemplates } from '../templates'
import { approvePlugin, disablePlugin, enablePlugin, listPlugins, rejectPluginProposal, removePluginData, savePluginCss, savePluginSettings, uninstallPlugin } from '../plugins/lifecycle'
import { installPluginArchive, preparePluginArchive } from '../plugins/install'
import { checkPluginFiles } from '../../../shared/plugins/check'
import { saveComponentSettings } from '../components'
import { SCAFFOLD_CATEGORIES, SCAFFOLD_TYPES, scaffoldPlugin } from '../../../shared/plugins/scaffold'
import { installFromRepository, listRepository, RepoError } from '../plugins/repository'
import { packFiles } from '../plugins/pack-files'
import { createRedirect, deleteRedirect, listRedirects } from '../redirects'
import { revokeAllPreviewLinks } from '../preview-links'
import { adminUndoChange, listAgentAudit, presetsView } from './admin'
import { createEmbed, listEmbeds } from '../site'
import { binPage, listVersions, restoreVersion } from '../pages'
import { listReleases, rollbackSite, unpublishPage } from '../publish'
import { addSitePart } from '../site-parts'
import { addMemory, deleteMemory, listMemory, MEMORY_MAX_CHARS } from '../memory'
import { sendTestEmail } from '../email'
import { disconnectGoogle, startGoogleConnect } from '../gmail'
import { disconnectXaiOauth } from '../xai-oauth'
import { changeSiteDomain, listSiteDomains } from '../multisite/domain-admin'
import { contentField, kitField } from '../multisite/kit-fields'
import { createSiteAs, listSitesFor, type CreatedSite } from '../multisite/site-admin'
import { assertCanPublish, takeCall } from './limits'
import { resolvePage } from './gateway'
import type { Operation, OperationDoc } from './operations'
import { PEOPLE_OPERATIONS } from './people-operations'
import { MAIL_OPERATIONS } from './mail-operations'
import { OIDC_OPERATIONS } from './oidc-operations'
import { DRAFT_UNDO, exemptUndo, type OperationUndo } from './undo'
import { GuiContent } from './gui-content'
import { GuiAdmin } from './gui-admin'
import { GuiBrand } from './gui-brand'
import { GuiInfra } from './gui-infra'
import { GuiPlugins } from './gui-plugins'
import { GuiSite } from './gui-site-ops'
import { agentPrincipal } from './principal'
import { deletePageUndo } from './undo-pages'
import { unpublishPageUndo } from './undo-unpublish'
import {
  approveSoulProposalUndo,
  publishBrandUndo,
  rejectSoulProposalUndo,
  setAgentAlertsUndo,
  updateBackupSettingsUndo,
  updateSettingsUndo,
  updateSiteVoiceUndo,
  updateSoulUndo,
} from './undo-settings-brand'
import {
  archiveEmbedUndo,
  createEmbedUndo,
  updateEmbedUndo,
  createRedirectUndo,
  deleteRedirectUndo,
  publishPageTypeUndo,
} from './undo-page-types-redirects-embeds'
import { acceptMemoryUndo } from './undo-memory'
import {
  decidePluginUndo,
  installPluginUndo,
  removePluginUndo,
  savePluginSettingsUndo,
  setComponentStyleUndo,
  setPluginCssUndo,
  setPluginEnabledUndo,
} from './undo-plugins'
import { deleteMediaUndo } from './undo-media'
import { addMemoryUndo, deleteMemoryUndo } from './undo-memory'
import type { SignedInAgent } from './tokens'

// ---------------------------------------------------------------------------------------------------------------------
// Inputs

const ident = (what: string, example: string) => z.string().trim().min(1).max(80).meta({ description: what, examples: [example] })
const pageRef = {
  page_id: z.string().trim().max(80).optional().meta({ description: 'The page id from list_pages. Give this or `path`.' }),
  path: z.string().trim().max(300).optional().meta({ description: 'The page address, for example "/privacy". Give this or `page_id`.' }),
}
const note = z.string().trim().max(1000).optional().meta({ description: 'An optional note kept with the publish record.' })
const paging = {
  page: z.coerce.number().int().min(1).optional().meta({ description: 'Page number, from 1.' }),
  page_size: z.coerce.number().int().min(1).max(100).optional().meta({ description: 'Rows per page, up to 100. Default 25.' }),
}
const none = z.object({}).strict()
const siteIds = z.array(z.string().trim()).min(1).max(50).nullable().optional().meta({ description: 'Sites it may be used on. null: all the owner\'s.' })
const withReason = z.object({ reason }).strict()

/** MCP nested inputs: snake_case in JSON Schema, camelCase after parse (shared storage / services). */
const mcpSettingsPatchSchema = z.preprocess(stripRetiredSettings, mcpSnakeSchema(settingsPatchObject)) as z.ZodType<SettingsPatch>
const mcpAgentRuleSchema = mcpSnakeSchema(agentRuleSchema) as z.ZodType<Omit<AgentRule, 'id'> & { id?: string }>
const mcpTokenLimitsSchema = mcpSnakeSchema(limitsSchema) as z.ZodType<Partial<RateLimits>>
const mcpTemplateRulesSchema = mcpSnakeSchema(templateRulesSchema) as z.ZodType<TemplateRules>

const I = {
  getSettings: none,
  updateSettings: z.object({ patch: mcpSettingsPatchSchema.meta({ description: 'Any subset of: name, primary_domain (like example.org), title_pattern, timezone (IANA, like Europe/London), allowed_embed_providers, tracking, seo, search (enabled), ai, mail, choices. Nested fields are snake_case. Only the fields you send change.' }), reason }).strict(),
  writeSecret: z.object({ name: z.enum(USER_SECRET_NAMES), value: z.string().min(1).max(4000).meta({ description: 'The new secret value. It is stored encrypted and can never be read back.' }), reason }).strict(),
  setAgentAlerts: z.object({ url: z.string().max(500).nullable().meta({ description: 'The https address that receives alerts, or null to turn alerts off.' }), events: z.array(z.enum(['published', 'blocked', 'token_paused', 'publish_volume'])).max(4), secret: z.string().min(8).max(200).nullable().optional().meta({ description: 'Signing secret (write-only). A string sets it, null removes it, leave out to keep it.' }), reason }).strict(),
  sendTestEmail: z.object({ to: z.string().trim().toLowerCase().max(254).optional().meta({ description: 'Where to send it. Default: the owner\'s own address.' }), reason }).strict(),
  approveSoulProposal: z
    .object({
      proposal_id: ident('The proposal id from list_soul_proposals.', 'sp_01K...'),
      overwrite: z.boolean().optional().meta({ description: 'True only after you have read the diff against the current personality and still want this text.' }),
      current_hash: z.string().max(128).nullable().optional().meta({ description: 'currentHash from list_soul_proposals. Send it with overwrite so a change made after you looked is not overwritten.' }),
      reason,
    })
    .strict(),
  rejectSoulProposal: z
    .object({
      proposal_id: ident('The proposal id from list_soul_proposals.', 'sp_01K...'),
      note: z.string().trim().max(500).optional().meta({ description: 'Optional note stored with the rejection, under 500 characters.' }),
      reason,
    })
    .strict(),
  changeDomain: z
    .object({
      change: z.enum(['add', 'confirm', 'fail', 'primary', 'remove']).meta({ description: 'add a hostname, confirm or fail a pending address (operator only), set primary, or remove.' }),
      id: z.string().max(80).optional().meta({ description: 'The domain id from list_domains. Needed for confirm, fail, primary and remove.' }),
      hostname: z.string().trim().max(253).optional().meta({ description: 'The address to add, like www.example.org. Used when change is add.' }),
      fail_reason: z.string().max(300).optional().meta({ description: 'When change is fail, the note stored on the address. Leave out for the default note. This is not the audit reason.' }),
      reason,
    })
    .strict(),
  createSite: z.object({ name: z.string().trim().min(1).max(120), slug: z.string().trim().toLowerCase().max(48).optional().meta({ description: 'Leave out to derive it from the name.' }), kit: kitField, content: contentField, reason }).strict(),
  listUsers: none,
  inviteUser: z.object({ email: z.string().trim().email().max(254), name: z.string().trim().min(1).max(100), role: z.enum(ROLES_WITH_NONE).meta({ description: 'publisher, designer or admin (the ladder: admin > designer > publisher), or none (operators only).' }), is_operator: z.boolean().optional().meta({ description: 'Operator flag (god mode). Only an operator owner may set it.' }), active: z.boolean().optional().meta({ description: 'true: active now, no password or invite email, so it can own a token at once. Forgot password sets one later.' }), site_id: z.string().trim().min(1).max(80).optional().meta({ description: 'The site to invite onto. Leave out for the site in the URL. Only an operator may name another site.' }), reason }).strict(),
  updateUser: z.object({ user_id: ident('The user id from list_users.', 'usr_01K...'), role: z.enum(ROLES_WITH_NONE).optional(), is_operator: z.boolean().optional(), status: z.enum(['active', 'deactivated']).optional().meta({ description: 'active or deactivated.' }), reason }).strict(),
  updateToken: z
    .object({
      token_id: ident('The token id from list_tokens.', 'agt_01K...'),
      name: z.string().trim().min(1).max(80).optional(),
      access: z.enum(['read', 'draft']).optional(),
      rules: z.array(mcpAgentRuleSchema).max(50).optional().meta({ description: 'The full list of deny rules (replaces the old list). Nested rule fields are snake_case (page_templates, page_paths, site_parts).' }),
      expires_at: z.iso.datetime().nullable().optional(),
      ip_allow: z.array(z.string().trim().min(1).max(64)).max(20).nullable().optional(),
      limits: mcpTokenLimitsSchema.optional().meta({ description: 'Rate limits: read_per_minute, write_per_minute, publish_per_hour, publish_per_day.' }),
      status: z.enum(['active', 'paused']).optional().meta({ description: 'active or paused.' }),
      site_ids: siteIds,
      reason,
    })
    .strict(),
  revokeToken: z.object({ token_id: ident('The token id from list_tokens.', 'agt_01K...'), reason }).strict(),
  createToken: z
    .object({
      name: z.string().trim().min(1).max(80).meta({ description: 'A name people will recognise, for example "Claude Code, Sam".' }),
      owner_user_id: ident('The user the token acts as (from list_users). Leave out for your own owner.', 'usr_01K...').optional(),
      access: z.enum(['read', 'draft']).default('draft'),
      expires_in_days: z.number().int().min(1).max(3650).nullable().optional().meta({ description: `Days until the token stops working. Leave out for ${TOKEN_DEFAULT_EXPIRY_DAYS} days. null means it does not expire.` }),
      site_ids: siteIds,
      reason,
    })
    .strict(),
  rotateToken: z.object({ token_id: ident('The token id from list_tokens.', 'agt_01K...'), reason }).strict(),
  setAgentsPaused: z.object({ paused: z.boolean().meta({ description: 'true stops every token at once (this one too, after this call). false resumes.' }), reason }).strict(),
  getBrand: none,
  publishBrand: z.object({ note, reason }).strict(),
  pageTypeRef: { id: z.string().trim().max(80).optional().meta({ description: 'The page type id from list_page_types.' }), key: z.string().trim().max(40).optional().meta({ description: 'Or its key, like "campaign".' }) },
  listPlugins: none,
  listRepo: z.object({ repo_url: z.string().max(300).optional() }).strict(),
  installPlugin: z.object({
    files: z.record(z.string().trim().min(1).max(120), z.string().max(512 * 1024)).meta({ description: 'Text files for one plugin, keyed by path inside the package. Only .json, .html, .css, .svg, .js. At most 32 files and 512 KiB. Include plugin.json.', examples: [{ 'plugin.json': '{"id":"acme-note"}', 'note.html': '<section>Hello</section>' }] }),
    trust_scripts: z.boolean().optional().meta({ description: 'True only once the person agrees this self-installed plugin may run its own JavaScript on the public site.' }),
    confirm_origins: z.boolean().optional().meta({ description: 'True once the person agrees to the external addresses it asks for (when the site lets installers confirm them).' }),
    reason,
  }).strict(),
  installFromRepo: z.object({
    plugin_id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
    version: z.string().min(1).max(32),
    repo_url: z.string().max(300).optional(),
    trust_scripts: z.boolean().optional().meta({ description: 'True only once the person agrees this self-installed plugin may run its own JavaScript on the public site.' }),
    confirm_origins: z.boolean().optional().meta({ description: 'True once the person agrees to the external addresses it asks for (when the site lets installers confirm them).' }),
    reason,
  }).strict(),
  pluginRef: ident('The plugin id (like "acme-note") from list_plugins.', 'acme-note'),
  createRedirect: z.object({ from_path: z.string().max(300).meta({ description: 'The old address, starting with /.' }), to_path: z.string().max(500).meta({ description: 'Where it goes: an address on this site or a full https link.' }), status_code: z.union([z.literal(301), z.literal(302)]).optional(), reason }).strict(),
  createEmbed: z.object({
    provider: z.string().min(1).max(40).meta({ description: 'virtuous (Virtuous CRM), virtuous_raise (Virtuous Raise), youtube, vimeo, google_maps, calendly, mailchimp, eventbrite, tally, google_forms, iframe.' }),
    name: z.string().trim().min(1).max(100),
    config: z.record(z.string().max(40), z.string().max(4000)).meta({ description: 'formId, videoId, url or eventId. virtuous_raise also needs organizationId. virtuous_raise kind is donation (default) or lead.' }),
    reason,
  }).strict(),
  pageVersion: ident('The version id from list_page_versions.', 'ver_01K...'),
  createSitePart: z.object({
    kind: z.enum(['header', 'footer', 'menu', 'banner']).meta({ description: 'header, footer, menu or banner. A site has one header and one footer.' }),
    label: z.string().trim().min(1).max(60).optional().meta({ description: 'A short name, up to 60 characters. Required for a menu or a banner. Leave it out for a header or a footer to use Header or Footer.' }),
    reason,
  }).strict(),
  audit: z.object({ ...paging, target_type: z.string().max(40).optional(), target_id: z.string().max(64).optional(), actor_id: z.string().max(64).optional() }).strict(),
  addMemory: z.object({ scope: z.enum(['site', 'user']), text: z.string().trim().min(1).max(MEMORY_MAX_CHARS), reason }).strict(),
  jobId: z.object({ job_id: ident('A job id returned by another tool.', 'job_01K...') }).strict(),
}

// ---------------------------------------------------------------------------------------------------------------------
// Helpers

const HINT_SECURITY = ' Not enforced, just good practice: this changes who can get in or what is exposed, so say what you will change and let the person confirm first.'
const HINT_DESTRUCTIVE = ' Not enforced, just good practice: say what will be lost and let the person confirm first, unless they asked for exactly this.'
const HINT_SECRET = ' Not enforced, just good practice: prefer that the person types a secret into Settings themselves, because anything you are given passes through this chat.'
const READ_EFFECT = 'Nothing changes. Safe to call at any time.'

/** The token's owner as the core sees them: the same actor the builder would use. */
const actorOf = (agent: SignedInAgent) => agent.actor

function need(agent: SignedInAgent, action: Action, what: string): void {
  if (!can(agent.actor, action)) throw forbidden(`Your owner may not ${what}.`)
}

/** Keep the origin and drop any path, query or login: an alert address can itself be a credential. */
export function redactUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    return `${u.protocol}//${u.host}/… (path hidden)`
  } catch {
    return '(hidden)'
  }
}

function safeSettings(ctx: ServiceCtx, agent: SignedInAgent) {
  need(agent, 'settings.manage', 'manage settings')
  const s = getSettings(ctx)
  return { ...s, settings: { ...s.settings, agent: { ...s.settings.agent, webhook: { ...s.settings.agent.webhook, url: redactUrl(s.settings.agent.webhook.url) } } } }
}

function pickTemplate(ctx: ServiceCtx, input: { id?: string; key?: string }) {
  const all = listTemplates(ctx)
  const row = input.id ? all.find((t) => t.id === input.id) : input.key ? all.find((t) => t.key === input.key) : undefined
  if (!row) throw new AppError('not_found', 'No page type matches. Use list_page_types for the keys, or give its id.')
  return row
}

function merge(current: Record<string, unknown>, set?: Record<string, unknown>, unset?: string[]) {
  const next: Record<string, unknown> = { ...current, ...(set ?? {}) }
  for (const key of unset ?? []) delete next[key]
  return next
}

function publishLimited<T>(ctx: ServiceCtx, agent: SignedInAgent, send: () => T): T {
  assertCanPublish(ctx, agent.token)
  const out = send()
  takeCall(ctx, agent.token, 'publish')
  return out
}

/** A new site is not added to this token. Say so, and how the owner can grant it. */
function withNewSiteScope(agent: SignedInAgent, created: CreatedSite) {
  const canUse = agent.token.siteIds === null
  const note = canUse
    ? `This token can use the new site. Connect at /agent/s/${created.slug}/mcp.`
    : `This token cannot work on the new site. It is limited to other sites. ${TOKEN_SITE_SCOPE_FIX}`
  const next_steps = canUse
    ? [`Connect at /agent/s/${created.slug}/mcp. This token can use the new site.`]
    : [`This token cannot work on the new site. ${TOKEN_SITE_SCOPE_FIX} Do not add the site to this token yourself.`]
  return { ...created, this_token_can_use: canUse, note, next_steps }
}

function createSiteForToken(agent: SignedInAgent, input: { name: string; slug?: string; kit?: string; content?: boolean }) {
  const created = createSiteAs(actorOf(agent), input)
  if (created instanceof Promise) return created.then((site) => withNewSiteScope(agent, site))
  return withNewSiteScope(agent, created)
}

// ---------------------------------------------------------------------------------------------------------------------
// Table

interface MBase<T extends z.ZodType> {
  name: string
  aliases?: readonly string[]
  /** Omit for tools that are not deny-ruled by a manage_* action (e.g. get_job). */
  action?: ManageAction
  /** MCP group when action is omitted or should not decide the group. */
  group?: ToolGroup
  method?: 'GET' | 'POST'
  path: string
  input: T
  run: (ctx: ServiceCtx, agent: SignedInAgent, input: z.output<T>) => unknown
  summary: string
  what: string
  use: string
  not: string
  before?: string
  effect?: string
  returns: string
  hint?: string
  example: Record<string, unknown>
  exampleNote?: string
  errors?: OperationDoc['errors']
}

type M<T extends z.ZodType> =
  | (MBase<T> & { read: true; undo?: undefined; revokesCredential?: undefined })
  | (MBase<T> & { read?: false } & ({ revokesCredential: true; undo: Extract<OperationUndo, { kind: 'exempt' }> } | { revokesCredential?: false; undo: OperationUndo }))


/** Plain-words descriptions for fields whose meaning is the same wherever they appear, added where a tool did not give one. */
const FIELD_DESC: Record<string, string> = {
  name: 'A name, in plain words.',
  email: 'The person\'s email address.',
  role: 'publisher, designer or admin (the ladder: admin > designer > publisher), or none (operators only).',
  is_operator: 'The operator flag (god mode). Only an operator owner may set or clear it.',
  access: 'read (cannot change anything) or draft (acts as its owner).',
  expires_at: 'When the token stops working (ISO date and time). null means it does not expire. Leave it out to keep the current expiry.',
  ip_allow: 'IP addresses or IPv4 ranges (like 203.0.113.0/24) the token may be used from, or null for anywhere.',
  limits: 'Rate limits to change: read_per_minute, write_per_minute, publish_per_hour (hourly alert threshold, not a refusal), publish_per_day (stored, unused for refusal).',
  events: 'Which alerts to send: published, blocked, token_paused, publish_volume.',
  unset: 'Top-level fields to remove.',
  repo_url: 'Optional: a different https plugin repository. Leave out for the official one.',
  plugin_id: 'The plugin id from list_plugin_repository.',
  version: 'The version to install.',
  enabled: 'true to turn on, false to turn off.',
  decision: 'approve or reject.',
  status_code: '301 (permanent, the default) or 302 (temporary).',
  kind: 'header, footer, menu or banner. A site has one header and one footer.',
  label: 'A short label for people to recognise it.',
  scope: 'site (everyone, admins only) or user (the owner\'s own notes).',
  text: 'The note, up to 300 characters.',
  target_type: 'Only events about this kind of thing (page, user, site ...).',
  target_id: 'Only events about this id.',
  actor_id: 'Only events caused by this user id.',
}

/** Give every field a description (the MCP docs test and the models both need one), keeping the schema strict. */
function described<T extends z.ZodType>(input: T): T {
  if (!(input instanceof z.ZodObject)) return input
  const shape = input.shape as Record<string, z.ZodType>
  const next: Record<string, z.ZodType> = {}
  for (const [key, field] of Object.entries(shape)) next[key] = field.meta()?.description || !FIELD_DESC[key] ? field : field.meta({ description: FIELD_DESC[key] })
  return z.object(next).strict() as unknown as T
}

const m = <T extends z.ZodType>(o: M<T>): Operation => {
  const read = !!o.read
  const doc: OperationDoc = {
    summary: o.summary,
    what: o.what,
    useWhen: [o.use],
    dontUseWhen: [o.not],
    before: o.before ? [o.before] : [],
    effect: (read ? READ_EFFECT : (o.effect ?? 'Changes the site at once (live).')) + (o.hint ?? ''),
    returns: o.returns,
    ...(o.errors ? { errors: o.errors } : {}),
    example: { input: o.example, note: o.exampleNote ?? 'The owner asked for this.' },
  }
  return {
    name: o.name,
    ...(o.aliases ? { aliases: o.aliases } : {}),
    level: read ? 'read' : 'manage',
    ...(o.action ? { action: o.action } : {}),
    ...(o.group ? { group: o.group } : {}),
    method: o.method ?? (read ? 'GET' : 'POST'),
    path: o.path,
    input: described(o.input),
    run: o.run as Operation['run'],
    doc,
    ...(read ? {} : { undo: o.undo, ...(o.revokesCredential ? { revokesCredential: true as const } : {}) }),
  } as Operation
}

const wantsRepo = (e: unknown): never => {
  if (e instanceof RepoError) throw new AppError('validation_failed', e.message, [{ path: 'repository', message: e.message }])
  throw e
}

export const ADMIN_OPERATIONS: Operation[] = [
  // ------------------------------------------------------------------ settings
  m({
    name: 'get_settings', action: 'manage_settings', read: true, path: '/manage/settings', input: I.getSettings,
    run: (ctx, agent) => safeSettings(ctx, agent),
    summary: 'Read the site settings: name, domain, tracking, SEO, AI and mail setup.',
    what: 'Returns the site name, public domain, title pattern, tracking ids, SEO, AI and mail settings, which secrets are set (yes or no, never the values) and the agent alert setup (address shortened). Mail includes the Google redirect URI to copy and the optional Workspace domain.',
    use: 'Before changing a setting, or when asked how the site is configured.', not: 'You want a secret value. Secrets are write-only and are never returned.',
    returns: '`name`, `primaryDomain`, `settings`, `secretsSet` (booleans), `mail`, `xaiOauth`.', example: {},
  }),
  m({
    name: 'update_settings', action: 'manage_settings', path: '/manage/settings/update', input: I.updateSettings,
    undo: updateSettingsUndo,
    run: (ctx, agent, input) => updateSettings(ctx, actorOf(agent), input.patch),
    summary: 'Change site settings: name, public domain, title pattern, time zone, tracking, SEO, AI, mail.',
    what: 'Applies a partial settings change, the same as the Settings screens. Nested patch fields are snake_case (`primary_domain` is the public domain). `timezone` is the IANA zone scheduled publish uses (default UTC). A change that affects public pages queues a site rebuild. A zone change does not.',
    use: 'The person asked to change the site name, domain, tracking ids, indexing, robots.txt, AI or mail settings.', not: 'Secrets (use write_secret), the AI personality (update_soul), site voice (update_site_voice), agent alerts (set_agent_alerts).',
    effect: 'LIVE. Saved at once; a rebuild is queued if public pages change.', returns: 'The settings as get_settings returns them, plus `rebuilding`.',
    hint: HINT_SECURITY,     example: { patch: { seo: { allow_indexing: true } }, reason: 'The owner asked to let search engines index the site.' },
  }),
  m({
    name: 'list_domains', action: 'manage_settings', read: true, path: '/manage/domains', input: none,
    run: (ctx, agent) => listSiteDomains(ctx, actorOf(agent)),
    summary: 'List this site\'s addresses and the DNS records for a new one.',
    what: 'The same list as Settings, Domains: each hostname, whether it is live, and the DNS records still to create. Site #1 is read-only here (its address is Settings, General). Needs multisite.',
    use: 'The person asked which addresses this site uses, or what DNS to create before an address can go live.', not: 'The public domain in Settings, General (get_settings primaryDomain), or another site (list_sites).',
    returns: '`provider`, `editable`, `operatorConfirms`, `domains` (id, hostname, kind, role, status, records).', example: {},
    errors: { forbidden: 'Only someone who may manage settings can list domains. A publisher is refused.' },
  }),
  m({
    name: 'change_domain', action: 'manage_settings', path: '/manage/domains/change', input: I.changeDomain,
    undo: exemptUndo('External side effect: domain / DNS verification and the edge config cannot be recalled by undo_change.'),
    run: (ctx, agent, input) => changeSiteDomain(ctx, actorOf(agent), input.change, { id: input.id, hostname: input.hostname, reason: input.fail_reason }),
    summary: 'Add, confirm, fail, make primary, or remove a site address.',
    what: 'The same changes as Settings, Domains, for this site only. Add stores a pending address and returns its DNS records. Confirm and fail put an address live or mark it failed, and only a platform operator may do those two. Primary and remove are for a site admin. Site #1\'s address stays in Settings, General.',
    use: 'The person asked to add an address, choose the primary, or remove one on this site.', not: 'You want another site (connect to its address) or the Settings, General public domain (update_settings).',
    effect: 'LIVE. The address list and the edge config change at once. Not undoable.',
    returns: 'The domain list, as list_domains returns it.',
    hint: HINT_SECURITY,
    example: { change: 'add', hostname: 'www.harbour.example', reason: 'The owner asked to add this address.' },
    errors: {
      forbidden: 'Only someone who may manage settings can change domains. Confirm and fail also need the operator flag, for a person and for a token.',
      invalid_state: 'This site\'s address is set in Settings, General, or the address is not in a state that allows this change.',
      validation_failed: 'The hostname is missing, too long, or not allowed (for example a built-in address).',
    },
  }),
  m({
    name: 'list_sites', group: 'site_admin', read: true, path: '/manage/sites', input: none,
    run: (_ctx, agent) => ({
      sites: listSitesFor(actorOf(agent)).sites.map((site) => ({ ...site, this_token_can_use: usableOn(agent.token, site.id) })),
    }),
    summary: 'List the sites your owner can open, with their role on each and whether this token can use it.',
    what: 'The builder\'s site switcher list: every site for an operator, including sites this token is not allowed to use. Empty when this process has no site pool. This connection is one site; another site is /agent/s/<slug>/mcp. The short address /agent/mcp is the only site, or a token limited to exactly one site. A token for several sites is refused there and told the per-site address. this_token_can_use is false when the token\'s site list leaves that site out. The builder\'s own list has no such flag.',
    use: 'The person asks which sites they have, or about another site. Before connecting to another site, to see whether this token can use it.', not: 'This site\'s addresses (list_domains). Which sites this token may use, as a short list: get_site you.site_scope.',
    returns: '`sites` (id, slug, name, role, legacy, this_token_can_use).', example: {},
  }),
  m({
    name: 'create_site', action: 'operator', path: '/manage/sites/create', input: I.createSite,
    undo: exemptUndo('Provisions a new site; not reversible via undo_change. Deleting the site is the undo.'),
    run: (_ctx, agent, input) => createSiteForToken(agent, input),
    summary: 'Operator only: create a new site, with starter parts or from a kit.',
    what: 'As Global, Sites. Leave kit out for a site with a live header, footer and main menu, your owner its first admin. With a kit, the site starts from that kit. content false applies only the look (brand, site parts and per-type defaults) and drops menus that would point at a page. A page that fails a blocking check stays a draft; drafts lists that page and the checks. The other pages are published. This does not publish past the check. Deleting the site is the undo. This token does not add the new site to its own list. this_token_can_use, note and next_steps say whether it can work there. A limited token cannot: the owner adds the site in Settings → Agents, or mints a token for it.',
    use: 'An operator asked for a new site, or for one that starts from a kit.', not: 'The owner is not an operator (it refuses). An existing site (there is no kit write for one).',
    effect: 'LIVE. The site exists at once. Not undoable.', returns: '`siteId`, `slug`, `this_token_can_use`, `note`, `next_steps`, and `drafts` when the site came from a kit (pages left as drafts, each with pageId, path, title and checks). Empty when every page published.',
    example: { name: 'Harbour Trust', kit: 'lumenvale', reason: 'The owner asked for a Lumenvale site for the Harbour Trust.' },
    errors: { validation_failed: 'The kit is not one of the kits. The message lists the keys. Or the site was not created: the message says why, and nothing was kept.' },
  }),
  m({
    name: 'write_secret', action: 'manage_settings', path: '/manage/secrets', input: I.writeSecret,
    undo: exemptUndo('Secrets are write-only; the prior value cannot be read back to restore.'),
    run: (ctx, agent, input) => writeSecret(ctx, actorOf(agent), input.name, input.value),
    summary: 'Store an API key or secret (write-only). It can never be read back.',
    what: 'Stores ai_api_key, cloudflare_token or google_oauth_client_secret, encrypted. The value is not returned, logged or audited; only the name is audited.',
    use: 'The person gave you a key and asked you to save it.', not: 'You want to read a secret. That is not possible, by design.',
    effect: 'LIVE. The secret is replaced at once.', returns: '`{ ok: true }`.', hint: HINT_SECRET, example: { name: 'cloudflare_token', value: '<the key the person gave you>', reason: 'The owner asked to connect Cloudflare cache purging.' },
  }),
  m({
    name: 'update_soul', action: 'manage_settings', path: '/soul', input: z.object({ text: z.string().meta({ description: `The full personality text, comments included. Comments are notes for people and are not counted. The assistant sees at most ${SOUL_CHAR_LIMIT.toLocaleString('en-GB')} characters; the raw text can be at most ${SOUL_RAW_MAX.toLocaleString('en-GB')}.`, examples: ['Be warm and brief. Use British spelling.'] }), reason }).strict(),
    undo: updateSoulUndo,
    run: (ctx, agent, input) => { const v = saveSoul(ctx, actorOf(agent), input.text); return { stripped_length: v.strippedLength, limit: v.limit, is_default: v.isDefault } },
    summary: 'Change the AI personality the builder assistant uses.',
    what: 'Saves new personality text, the same as Settings, AI personality. It applies at once to the builder assistant and the page planner. Outside agents do not read it.',
    use: 'The person asked to change how the assistant talks to them.', not: 'You want to change how published words sound (update_site_voice), or permissions.',
    effect: 'LIVE. Saved at once.', returns: '`stripped_length`, `limit`, `is_default`.', hint: ' Not enforced, just good practice: show the person the new text before saving.',
    example: { text: 'Be warm and brief. Use British spelling.', reason: 'The owner asked for a warmer, shorter voice.' },
    errors: { validation_failed: 'The text is over the limit. The message names the count and the limit.' },
  }),
  // Grouped with the other site-admin tools, but no manage_settings action: the read is the same as get_site.
  m({
    name: 'get_site_voice', read: true, group: 'site_admin', path: '/site/voice', input: none,
    run: (ctx) => getSiteVoice(ctx),
    summary: 'Read the house style for published words.',
    what: 'The stored house style, the length and the limit. Empty text means no house style is set. The same read as get_site: any token may call it. get_site.site_voice and sitebuilder://site-voice are these words with a short framing line.',
    use: 'Before update_site_voice, or when the person asks what the published words should sound like.', not: 'You want how the builder assistant talks (get_soul).',
    returns: '`text`, `limit`, `length`, `isUnset`.', example: {},
  }),
  m({
    name: 'update_site_voice', action: 'manage_settings', path: '/site-voice', input: z.object({ text: z.string().meta({ description: `The house style for published words: spelling, plain English, and words to use or avoid. At most ${SITE_VOICE_MAX_CHARS.toLocaleString('en-GB')} characters. Empty clears it.`, examples: ['British spelling. Say supporters, not donors.'] }), reason }).strict(),
    undo: updateSiteVoiceUndo,
    run: (ctx, agent, input) => { const v = saveSiteVoice(ctx, actorOf(agent), input.text); return { length: v.length, limit: v.limit, is_unset: v.isUnset } },
    summary: 'Change how published words on this site should sound.',
    what: 'Saves the house style, the same as Settings, Site voice. It applies at once. Every agent, including this one, reads it as get_site.site_voice. It does not change the builder assistant\'s personality.',
    use: 'The person asked to change spelling, tone or words for the pages visitors read.', not: 'You want to change how the assistant talks to them (update_soul), or permissions.',
    effect: 'LIVE. Saved at once.', returns: '`length`, `limit`, `is_unset`.', hint: ' Not enforced, just good practice: show the person the new text before saving.',
    example: { text: 'British spelling. Say supporters, not donors.', reason: 'The owner asked for this house style.' },
    errors: { validation_failed: 'The text is over the limit. The message names the count and the limit.' },
  }),
  m({
    name: 'agent_presets', action: 'manage_settings', read: true, path: '/manage/agent/presets', input: none,
    run: (_ctx, agent) => presetsView(actorOf(agent)),
    summary: 'List ready-made deny-rule presets and the action vocabulary.',
    what: 'The same list Settings shows when creating a token: read-only, drafts, takedown and copy-editor, plus every action key and its label. The rules are ordinary deny rules. Copy one into create_token or update_token.',
    use: 'The person wants a starting rule set for a token, or you need the action names those rules can name.', not: 'You want this token\'s own rules (list_tokens) or to change a token (update_token).',
    returns: '`presets` (key, label, access, description, rules) and `actions` (key, label).', example: {},
    errors: { forbidden: 'Only someone who may manage settings can see the presets.' },
  }),
  m({
    name: 'list_agent_audit', action: 'manage_settings', read: true, path: '/manage/agent/audit',
    input: z.object({ ...paging, token_id: z.string().trim().max(80).optional().meta({ description: 'Only events by or about this token.' }) }).strict(),
    run: (ctx, agent, input) => listAgentAudit(ctx, actorOf(agent), { page: input.page ?? 1, pageSize: input.page_size ?? 25, tokenId: input.token_id }),
    summary: 'List agent audit events on this site, newest first.',
    what: 'Settings, Agents, Activity: tokens made or changed, edits, publishes, blocked attempts.',
    use: 'The person asks what agents did, or why a token was paused.', not: 'This token\'s own changes: list_changes.',
    returns: '`items` (with `tokenName`), `page`, `pageSize`, `total`.', example: {},
  }),
  m({
    name: 'list_agent_changes', action: 'manage_settings', read: true, path: '/manage/agent/changes',
    input: z.object({
      status: z.enum(CHANGE_STATUSES).optional().meta({ description: 'Only changes in this state. Leave out for every state.', examples: ['published'] }),
      token_id: z.string().trim().max(80).optional().meta({ description: 'Only changes made by this token.', examples: ['tok_01K'] }),
      limit: z.coerce.number().int().min(1).max(200).optional().meta({ description: 'How many rows to return, up to 200. Default 50.' }),
    }).strict(),
    run: (ctx, agent, input) => GuiContent.listAgentChanges(ctx, agentPrincipal(agent, 'rest'), { status: input.status, tokenId: input.token_id, limit: input.limit }),
    summary: 'List every agent change on this site.',
    what: 'Settings, Agent changes: every token change, not only the ones this token made. list_agent_audit is the audit log (agent events). This is the change rows.',
    use: 'The person asks what agents changed, or you need a change id for get_agent_change or preview_agent_change.',
    not: 'You want your own open changes (list_changes) or the audit log (list_agent_audit).',
    returns: '`changes` (id, title, status, reason, token, targets).',
    example: {},
    errors: { forbidden: 'Only someone who may manage settings can see every agent change.' },
  }),
  m({
    name: 'get_agent_change', action: 'manage_settings', read: true, path: '/manage/agent/changes/get',
    input: z.object({ change_id: ident('The change id from list_agent_changes.', 'chg_01K') }).strict(),
    run: (ctx, agent, input) => GuiContent.getAgentChange(ctx, agentPrincipal(agent, 'rest'), input),
    summary: 'Read one agent change as an admin.',
    what: 'The full change, including one this token did not make. list_agent_audit does not return the change document.',
    use: 'The person asks what one agent change contains.',
    not: 'You made it yourself and have the id: get_change. You want the audit log: list_agent_audit.',
    returns: 'The change view.',
    example: { change_id: 'chg_01K' },
    errors: { forbidden: 'Only someone who may manage settings can read another principal\'s change.', not_found: 'No change with that id.' },
  }),
  m({
    name: 'preview_agent_change', action: 'manage_settings', read: true, path: '/manage/agent/changes/preview',
    input: z.object({ change_id: ident('The change id from list_agent_changes.', 'chg_01K') }).strict(),
    run: (ctx, agent, input) => GuiContent.previewAgentChange(ctx, agentPrincipal(agent, 'rest'), input),
    summary: 'Preview an agent change for an admin.',
    what: 'Documents and diffs for the pages and site parts the change touches. This is the Settings preview, not list_agent_audit.',
    use: 'The person wants to see what an agent change would publish before deciding.',
    not: 'You want the audit log (list_agent_audit) or your own preview (preview_change).',
    returns: 'Docs and diffs.',
    example: { change_id: 'chg_01K' },
    errors: { forbidden: 'Only someone who may manage settings can preview every agent change.', not_found: 'No change with that id.' },
  }),
  m({
    name: 'get_soul', action: 'manage_settings', read: true, path: '/manage/soul', input: none,
    run: (ctx, agent) => { need(agent, 'settings.manage', 'read the AI personality'); return getSoul(ctx) },
    summary: 'Read the full AI personality, comments included.',
    what: 'The same text Settings, AI personality shows: raw text, the shipped default, the stripped length and the limits. Comments are notes for people. Outside agents do not receive this text.',
    use: 'Before update_soul, or when the person asks what the personality says, including the comments.', not: 'You want how published words should sound (get_site.site_voice or sitebuilder://site-voice).',
    returns: '`text`, `defaultText`, `strippedLength`, `limit`, `rawLimit`, `isDefault`.', example: {},
  }),
  m({
    name: 'list_soul_proposals', action: 'manage_settings', read: true, path: '/soul/proposals', input: none,
    run: (ctx, agent) => listSoulProposals(ctx, actorOf(agent)),
    summary: 'List leftover AI personality proposals.',
    what: 'Pending proposals (with the proposed text) and the 20 newest decided ones. Nothing creates new proposals: update_soul saves at once. These rows are from before 2 Dec 2026.',
    use: 'The person asks what old personality proposals are still waiting.', not: 'You want to change the voice now (update_soul).',
    returns: '`proposals`, `currentHash`, `currentText`.', example: {},
  }),
  m({
    name: 'approve_soul_proposal', action: 'manage_settings', path: '/soul/proposals/approve', input: I.approveSoulProposal,
    undo: approveSoulProposalUndo,
    run: (ctx, agent, input) => approveSoulProposal(ctx, actorOf(agent), input.proposal_id, { overwrite: input.overwrite, currentHash: input.current_hash }),
    summary: 'Approve a leftover AI personality proposal.',
    what: 'Saves the proposed text as the personality and marks the proposal approved. A stale proposal (the personality changed since) needs overwrite, and current_hash must still match what list_soul_proposals showed.',
    use: 'An admin asked you to apply one of the leftover proposals.', not: 'You are writing a new personality (update_soul). The proposal is not pending.',
    effect: 'LIVE. The personality changes at once.', returns: 'The saved personality view, plus `proposalId` and `status` ("approved").',
    hint: ' Not enforced, just good practice: show the person the proposed text before approving.',
    example: { proposal_id: 'sp_01K', reason: 'The owner asked to apply this leftover personality proposal.' },
    errors: {
      forbidden: 'Only someone who may manage settings can approve. A designer is refused.',
      conflict: 'The proposal is stale, or the personality changed again after current_hash was taken.',
      invalid_state: 'The proposal is not pending.',
      validation_failed: 'The proposed text is over the personality limit.',
    },
  }),
  m({
    name: 'reject_soul_proposal', action: 'manage_settings', path: '/soul/proposals/reject', input: I.rejectSoulProposal,
    undo: rejectSoulProposalUndo,
    run: (ctx, agent, input) => rejectSoulProposal(ctx, actorOf(agent), input.proposal_id, { note: input.note }),
    summary: 'Reject a leftover AI personality proposal.',
    what: 'Marks the proposal rejected. The live personality does not change.',
    use: 'An admin asked you to close a leftover proposal without using its text.', not: 'You want to change the voice (update_soul) or apply the proposal (approve_soul_proposal).',
    effect: 'LIVE. The proposal is closed. The personality is unchanged.', returns: '`proposalId`, `status` ("rejected").',
    example: { proposal_id: 'sp_01K', note: 'Not our voice.', reason: 'The owner asked to reject this leftover proposal.' },
    errors: { forbidden: 'Only someone who may manage settings can reject.', invalid_state: 'The proposal is not pending.', validation_failed: 'The note is over 500 characters.' },
  }),
  m({
    name: 'set_agent_alerts', action: 'manage_settings', path: '/manage/agent-alerts', input: I.setAgentAlerts,
    undo: setAgentAlertsUndo,
    run: (ctx, agent, input) => { const v = setWebhook(ctx, actorOf(agent), { url: input.url, events: input.events, ...(input.secret !== undefined ? { secret: input.secret } : {}) }); return { ...v, url: redactUrl(v.url) } },
    summary: 'Set where agent alerts (published, blocked, paused, publish volume) are sent.',
    what: 'Saves the alert address, the events to send and, write-only, the signing secret. The returned address is shortened.',
    use: 'The person asked to be alerted when agents publish, are blocked, are paused, or publish more than the hourly threshold.', not: 'You want to pause agents (set_agents_paused).',
    effect: 'LIVE. Saved at once.', returns: '`url` (shortened), `events`, `secretSet`.', hint: HINT_SECRET,
    example: { url: 'https://hooks.example.org/agents', events: ['published', 'blocked'], reason: 'The owner wants alerts in their chat.' },
  }),
  m({
    name: 'send_test_email', action: 'manage_settings', path: '/manage/mail/test', input: I.sendTestEmail,
    undo: exemptUndo('External side effect: sending mail cannot be recalled.'),
    run: (ctx, agent, input) => sendTestEmail(ctx, actorOf(agent), input.to),
    summary: 'Send a test email through the site\'s mail setup.',
    what: 'Sends a short test message to the owner (or the address given) to confirm mail works.',
    use: 'The person wants to check that mail is connected.', not: 'You want to email someone about anything else. This sends only the fixed test message.',
    effect: 'Sends one email now.', returns: '`sent`, `to`.', example: { reason: 'The owner asked to check that mail works.' },
  }),
  m({
    name: 'test_ai_connection', action: 'manage_settings', path: '/manage/ai/test', input: withReason,
    undo: exemptUndo('External side effect: billable AI probe; nothing durable to restore.'),
    run: async (ctx, agent) => {
      need(agent, 'settings.manage', 'manage settings')
      // Lazy: ai-loop imports ai, which may import operations (avoid ADMIN_OPERATIONS init cycle).
      const { testAiConnection } = await import('../ai-loop')
      return testAiConnection(ctx)
    },
    summary: 'Check that the AI provider settings work.',
    what: 'Makes one small request to the configured AI provider and reports the model and token counts.',
    use: 'The person changed AI settings or a key and wants to check them.', not: 'You want to change the AI settings (update_settings, write_secret).',
    effect: 'Makes one small, billable AI request.', returns: '`ok`, `model`, `reply`, `tokensIn`, `tokensOut`.', example: { reason: 'The owner just added the AI key.' },
  }),
  m({
    name: 'start_google_mail_connect', action: 'manage_settings', path: '/manage/mail/google/start', input: withReason,
    undo: exemptUndo('Starts external OAuth; nothing is stored until a person completes sign-in.'),
    run: (ctx, agent) => startGoogleConnect(ctx, actorOf(agent)),
    summary: 'Start connecting Google Workspace for mail. Returns a sign-in link for a person to open.',
    what: 'Returns the Google sign-in address. A person must open it and approve in their browser; the connection completes there.',
    use: 'The person wants mail sent through their Google account.', not: 'Google client id or secret are not set yet (update_settings, write_secret first).',
    effect: 'Nothing changes until a person completes the sign-in.', returns: '`url` for the person to open.', example: { reason: 'The owner asked to connect Google mail.' },
  }),
  m({
    name: 'disconnect_google_mail', action: 'manage_settings', path: '/manage/mail/google/disconnect', input: withReason,
    revokesCredential: true,
    undo: exemptUndo('Revokes a credential; reconnect via OAuth.'),
    run: (ctx, agent) => { disconnectGoogle(ctx, actorOf(agent)); return { ok: true } },
    summary: 'Disconnect the Google Workspace mail connection.',
    what: 'Deletes the stored Google connection. Mail stops until someone connects again.',
    use: 'The person asked to disconnect Google mail.', not: 'You only want to change the from address (update_settings).',
    effect: 'LIVE. The connection is removed at once.', returns: '`{ ok: true }`.', hint: HINT_DESTRUCTIVE, example: { reason: 'The owner is changing mail provider.' },
  }),
  m({
    name: 'disconnect_xai_login', action: 'manage_settings', path: '/manage/ai/xai/disconnect', input: withReason,
    revokesCredential: true,
    undo: exemptUndo('Revokes a credential; reconnect via OAuth.'),
    run: (ctx, agent) => disconnectXaiOauth(ctx, actorOf(agent)),
    summary: 'Disconnect the xAI sign-in used by the builder assistant.',
    what: 'Revokes and deletes the stored xAI sign-in. The assistant stops working until someone signs in again.',
    use: 'The person asked to disconnect xAI.', not: 'You only want to change the model (update_settings).',
    effect: 'LIVE. The sign-in is removed at once.', returns: '`{ ok: true }`.', hint: HINT_DESTRUCTIVE, example: { reason: 'The owner asked to disconnect xAI.' },
  }),
  // ------------------------------------------------------------------ users
  m({
    name: 'list_users', action: 'manage_users', read: true, path: '/manage/users', input: I.listUsers,
    run: (ctx, agent) => listUsers(ctx, actorOf(agent)),
    summary: 'List the people who can sign in, with their role and status.',
    what: 'Returns id, email, name, role, operator flag, status, last sign-in and whether two-factor sign-in is on, for every user of this site.',
    use: 'Before inviting or changing someone.', not: 'You want page content or agent tokens (list_tokens).',
    returns: '`items` (id, email, name, role, isOperator, status, lastLoginAt, totpEnabled).', example: {},
  }),
  m({
    name: 'invite_user', action: 'manage_users', path: '/manage/users/invite', input: I.inviteUser,
    undo: exemptUndo('Access settings (users, roles, the operator flag, invites and tokens) are not undone; they are recorded in the audit log.'),
    run: (ctx, agent, input) => inviteAndNotify(ctx, actorOf(agent), { email: input.email, name: input.name, role: input.role, isOperator: input.is_operator, active: input.active, site_id: input.site_id }),
    summary: 'Invite a person and give them a role.',
    what: 'Creates the account and emails the invite link (not with `active: true`). On an install that cannot send mail, no email is sent: the reply carries `inviteUrl` and `emailConfigured: false`, and you should pass the link on to the person. Roles: publisher, designer, admin or none (operators only). Only an operator owner can set the operator flag. An invite cannot be undone; deactivate the account with update_user instead. Changes are recorded in the audit log. Re-inviting the same email reuses the deactivated row.',
    use: 'The person asked to add someone to the site.', not: 'You want to change an existing user (update_user).',
    effect: 'LIVE. The account exists at once and an email is queued, unless the install cannot send mail.', returns: '`user` (id, email, name, role, status), plus `inviteUrl` when the link is shown to the admin, and `emailConfigured: false` when the install cannot send mail.', hint: HINT_SECURITY,
    example: { email: 'sam@example.org', name: 'Sam Lee', role: 'designer', reason: 'The owner asked to add Sam as a designer.' },
  }),
  m({
    name: 'update_user', action: 'manage_users', path: '/manage/users/update', input: I.updateUser,
    undo: exemptUndo('Access settings (users, roles, the operator flag, invites and tokens) are not undone; they are recorded in the audit log.'),
    run: (ctx, agent, input) => { updateUser(ctx, actorOf(agent), input.user_id, { role: input.role, isOperator: input.is_operator, status: input.status }); return { ok: true } },
    summary: 'Change a user\'s role, operator flag or active status.',
    what: 'Changes the role, deactivates or reactivates a person. A deactivated person is signed out everywhere. Only an admin or an operator may do this, on every door. A role cannot be set above the caller\'s own level. Only an operator can change the operator flag. A role cannot be set on an operator (they have full access on every site): clear the operator flag first. You cannot remove your own owner\'s admin access.',
    errors: {
      forbidden: 'You may not manage users, the new role is above your own, or only an operator may change the operator flag.',
      invalid_state: 'You cannot remove your own admin access, set a role on an operator, or deactivate or clear the last operator.',
    },
    use: 'The person asked to change what someone can do, or to remove their access.', not: 'You want to invite someone new (invite_user).',
    effect: 'LIVE. Applies at once.', returns: '`{ ok: true }`.', hint: HINT_SECURITY, example: { user_id: 'usr_01K...', role: 'designer', reason: 'The owner asked to promote Sam.' },
  }),
  m({
    name: 'reset_user_totp', action: 'manage_users', path: '/manage/users/reset-totp',
    input: mcpSnakeSchema(z.object({
      userId: ident('The user id from list_users.', 'usr_01K...'),
      reason,
    }).strict()),
    revokesCredential: true,
    undo: exemptUndo('Security: TOTP reset is irreversible via undo_change.'),
    run: (ctx, agent, input) => GuiAdmin.resetUserTotp(ctx, agentPrincipal(agent, 'rest'), { user_id: input.userId }),
    summary: 'Reset a user\'s two-factor sign-in.',
    what: 'Clears two-factor sign-in so they can enrol again. The stored secret is not returned. Resetting your own is refused: turn it off from your account. Their role on this site cannot be above yours.',
    use: 'The person asked to turn off someone else\'s two-factor sign-in.',
    not: 'You want to turn off your own. Do that from the account screen. Or their role on this site is above yours: only an operator can reset an operator.',
    effect: 'LIVE. Two-factor is off at once.',
    returns: '`{ ok: true }`.',
    hint: HINT_SECURITY,
    example: { user_id: 'usr_01K...', reason: 'The owner asked to reset Sam\'s two-factor sign-in.' },
  }),
  // ------------------------------------------------------------------ agent tokens
  m({
    name: 'list_tokens', action: 'manage_tokens', read: true, path: '/manage/tokens', input: none,
    run: (ctx, agent) => ({ tokens: listAgentTokens(ctx, actorOf(agent)).map((t) => ({ ...t, this_token: t.id === agent.token.id })) }),
    summary: 'List the agent tokens: name, access, rules, status. Never the secrets.',
    what: 'Returns the agent tokens that work on this site, with their owner, access level, deny rules, limits, status and last use. Secrets and hashes are never shown.',
    use: 'Before changing or revoking a token.', not: 'You want your own permissions (get_site).',
    returns: '`tokens` (id, name, prefix, access, status, rules, limits, siteIds, sites, affordances, expiresAt, lastUsedAt, this_token). `sites` is null when the token follows its owner, or { id, slug, name } for each named site. `affordances.followOwner` is whether this caller may set the site list back to every site the owner can open.', example: {},
  }),
  m({
    name: 'update_token', action: 'manage_tokens', path: '/manage/tokens/update', input: I.updateToken,
    undo: exemptUndo('Access settings (users, roles, the operator flag, invites and tokens) are not undone; they are recorded in the audit log.'),
    run: (ctx, agent, i) => updateAgentToken(ctx, actorOf(agent), i.token_id, { name: i.name, access: i.access, rules: i.rules, expiresAt: i.expires_at, ipAllow: i.ip_allow, limits: i.limits, status: i.status, siteIds: i.site_ids }),
    summary: 'Change another agent token: name, access, deny rules, limits, expiry, pause or resume.',
    what: 'Edits a token the same way Settings, Agents does. You cannot change your own access, rules, limits, expiry, address list or site list (that would undo the owner\'s limits), but you can pause yourself. An app connection may pause or narrow another token, and cannot widen, extend or resume one. A token change cannot be undone; it is recorded in the audit log.',
    use: 'The person asked to narrow, widen, rename, pause or resume a token.', not: 'You want to change your own limits. Ask the person to do it in Settings, Agents. An app connection cannot widen, extend or resume another token.',
    effect: 'LIVE. Applies at once.', returns: 'The token summary.', hint: HINT_SECURITY, example: { token_id: 'agt_01K...', status: 'paused', reason: 'The owner asked to pause the drafting token.' },
  }),
  m({
    name: 'create_token', action: 'manage_tokens', path: '/manage/tokens/create', input: I.createToken,
    revokesCredential: true,
    undo: exemptUndo('Security: returns a new token secret once; cannot restore a prior secret.'),
    run: (ctx, agent, i) =>
      createAgentToken(ctx, actorOf(agent), {
        name: i.name,
        access: i.access,
        rules: [],
        // The day count is decided in decideTokenExpiry. Leaving it out is 90 days; null does not expire.
        ...(i.expires_in_days === undefined ? {} : { expiresInDays: i.expires_in_days }),
        ...(i.owner_user_id ? { ownerUserId: i.owner_user_id } : {}),
        ...(i.site_ids !== undefined ? { siteIds: i.site_ids } : {}),
      }),
    summary: 'Make an agent token for a user (or your own owner). Returns the secret once.',
    what: `Acts as its owner with the owner's role. Never wider than you: owner's role at most yours, your deny rules and address list carry over, and it expires no later than you. Leave expires_in_days out for ${TOKEN_DEFAULT_EXPIRY_DAYS} days; null means it does not expire. Narrow it after with update_token. An app connection cannot make tokens.`,
    use: 'The person asked for a token for themselves, a colleague or another AI.', not: 'You are an app connection (make one in Settings, Agents), or you want a new secret for an existing token (rotate_token).',
    effect: 'LIVE. Works at once.', returns: '`token` (summary, including expiresAt) and `secret` (shown once).',
    hint: ' Hand the secret over once; do not repeat it.',
    example: { name: 'Sam\'s AI', owner_user_id: 'usr_01K...', expires_in_days: 90, reason: 'The owner asked for a token for Sam\'s assistant.' },
  }),
  m({
    name: 'rotate_token', action: 'manage_tokens', path: '/manage/tokens/rotate', input: I.rotateToken,
    revokesCredential: true,
    undo: exemptUndo('Security: old secret is invalidated immediately and cannot be restored.'),
    run: (ctx, agent, input) => regenerateAgentToken(ctx, actorOf(agent), input.token_id),
    summary: 'Give a token a new secret. The old secret stops at once. Returns the new one once.',
    what: 'Everything else about the token stays. Rotating your own ends this connection. An app connection cannot rotate tokens.',
    use: 'The person asked to rotate a token, or its secret leaked.', not: 'You are an app connection (make one in Settings, Agents), or you want to cut a token off for good (revoke_token).',
    effect: 'LIVE. The old secret stops at once.', returns: '`token` (summary) and `secret` (shown once).',
    example: { token_id: 'agt_01K...', reason: 'The owner thinks the old secret leaked.' },
  }),
  m({
    name: 'revoke_token', action: 'manage_tokens', path: '/manage/tokens/revoke', input: I.revokeToken,
    revokesCredential: true,
    undo: exemptUndo('Security: token revoke is permanent; mint a new token instead.'),
    run: (ctx, agent, input) => revokeAgentToken(ctx, actorOf(agent), input.token_id),
    summary: 'Revoke an agent token for good. Revoking your own ends this connection.',
    what: 'Marks the token revoked. It stops working at once and cannot be restored; make a new one with create_token or in Settings, Agents.',
    use: 'The person asked to cut off a token.', not: 'You only want a pause (update_token with status "paused").',
    effect: 'LIVE. The token stops working at once.', returns: 'The token summary.', hint: HINT_DESTRUCTIVE, example: { token_id: 'agt_01K...', reason: 'The owner lost the laptop that held this token.' },
  }),
  m({
    name: 'set_agents_paused', action: 'manage_tokens', path: '/manage/agents/pause', input: I.setAgentsPaused,
    undo: exemptUndo('Access settings (users, roles, the operator flag, invites and tokens) are not undone; they are recorded in the audit log.'),
    run: (ctx, agent, input) => setAgentsPaused(ctx, actorOf(agent), input.paused),
    summary: 'Pause or resume every agent token at once (the kill switch).',
    what: 'While paused, every token is refused, this one included. Only a person can resume (in Settings, Agents), because a paused token cannot call anything.',
    use: 'The person asked to stop all agent access.', not: 'You only want to stop one token (update_token).',
    effect: 'LIVE. Applies at once.', returns: '`{ paused }`.', hint: HINT_SECURITY, example: { paused: true, reason: 'The owner asked to stop all agents.' },
  }),
  m({
    name: 'set_app_connections', action: 'manage_tokens', path: '/manage/agents/app-connections', input: z.object({ enabled: z.boolean(), reason }).strict(),
    undo: exemptUndo('Access settings are not undone; they are recorded in the audit log.'),
    run: () => { throw new AppError('internal', 'set_app_connections runs through its defined operation.') },
    summary: 'Allow or refuse AI app connections on this site.',
    what: 'When this is off, an app connection cannot act on this site. Bearer tokens still work. The connection stays.',
    use: 'The person asked to stop AI apps on this site.', not: 'You want to stop bearer tokens too (set_agents_paused).',
    effect: 'LIVE. Applies at once.', returns: '`{ enabled }`.', example: { enabled: false, reason: 'Stop apps for now.' },
  }),
  // ------------------------------------------------------------------ brand and site-wide CSS
  m({
    name: 'get_brand', action: 'manage_brand', read: true, path: '/manage/brand', input: I.getBrand,
    run: (ctx, agent) => { need(agent, 'page.read', 'read the brand'); const b = getBrand(ctx); return { revision: b.revision, doc: b.doc, checks: b.checks, state: b.pack.workflowState, has_unpublished_changes: b.pack.draftVersionId !== b.pack.publishedVersionId } },
    summary: 'Read the brand draft: colours, shape, fonts, logo, theme and site-wide CSS.',
    what: 'Returns the draft brand document (including `customCss`, the site-wide CSS, and `shape` when one is set), its revision, contrast checks and whether it has unpublished changes.',
    use: 'Before changing the look of the whole site.', not: 'You want one section\'s CSS (set_block_css).',
    returns: '`revision`, `doc`, `checks`, `state`, `has_unpublished_changes`.', example: {},
  }),
  m({
    name: 'edit_brand', action: 'manage_brand', path: '/manage/brand/edit', input: z.object({}).strict(),
    undo: DRAFT_UNDO,
    run: () => {
      throw new AppError('internal', 'edit_brand runs through its defined operation.')
    },
    summary: 'Change the brand draft: colours, shape, fonts, logo, theme, site-wide CSS.',
    what: 'Merges `set` over the draft brand at the top level and removes `unset` keys, then validates it the same way the builder does. Site-wide CSS is `customCss` and needs the same right as editing the brand (`brand.edit`). `theme` picks a built-in design layer (`default` or `showcase`, the look of showcase.skewstone.com); customCss loads after it. `shape` sets corners (soft, none, subtle, round), controls (pill, rounded, square), shadow (soft, none, lifted), density (regular, compact, airy), scale (regular, calm, bold, display), headings (heavy, regular, light, caps) and images (plain, framed). The first of each is today\'s look. Leave `shape` out to keep it. `unset` of `shape` removes it. The showcase sheet does not set radii, type, spacing or shadow. `fonts.hosted` is at most 3 of source-serif-4, inter, atkinson-hyperlegible, fraunces, manrope, space-grotesk. Nothing is live until publish_brand.',
    use: 'The person asked to change colours, shape, fonts, the look or site-wide CSS.', not: 'You want it live straight away (follow with publish_brand).',
    effect: 'Saves a DRAFT brand. Nothing on the live site changes until publish_brand.', returns: '`revision`, `doc`, `warnings`, `next_steps`.',
    example: { set: { customCss: '.site-footer { padding-block: 3rem; }' }, reason: 'The owner asked for more space in the footer.' },
  }),
  m({
    name: 'replace_brand', action: 'manage_brand', path: '/manage/brand/replace', input: z.object({}).strict(),
    undo: DRAFT_UNDO,
    run: () => {
      throw new AppError('internal', 'replace_brand runs through its defined operation.')
    },
    summary: 'Replace the brand draft with a whole document.',
    what: 'Saves the full draft from get_brand, with your changes, when base_revision still matches. The builder sends this. edit_brand merges a few fields instead. Nothing is live until publish_brand.',
    use: 'You have the whole brand document and the revision it was read at.',
    not: 'You are setting or clearing a few fields (edit_brand), or you want it live now (publish_brand after the draft is saved).',
    before: 'get_brand, for the revision and the current document.',
    effect: 'Saves a DRAFT brand. Nothing on the live site changes until publish_brand.',
    returns: '`revision`, `doc`, `warnings`, `reviewWithdrawn`.',
    example: { base_revision: 1, doc: { schemaVersion: 1 }, reason: 'The owner asked to replace the brand draft.' },
    exampleNote: 'Send the whole document get_brand returned. The example shows the shape, not a complete brand.',
    errors: {
      conflict: 'base_revision is ahead of the server, or someone else saved since. error.current is the draft now.',
      forbidden: 'You may not edit the brand.',
      validation_failed: 'The body is not { base_revision, doc, reason }, or the document is not a valid brand.',
    },
  }),
  m({
    name: 'publish_brand', action: 'manage_brand', path: '/manage/brand/publish', input: I.publishBrand,
    undo: publishBrandUndo,
    run: (ctx, agent, input) => { need(agent, 'brand.edit', 'change the brand'); return publishLimited(ctx, agent, () => publishBrand(ctx, actorOf(agent), { note: input.note ?? `Published by agent "${agent.token.name}" for its owner.` })) },
    summary: 'Publish the brand draft, putting the new look live.',
    what: 'Runs the same publish as the Publish button on the brand screen, as the token owner. The site rebuilds in about a minute.',
    use: 'The person confirmed the brand draft should go live.', not: 'There is no draft (edit_brand first). To re-render live pages that already match their published versions, call rebuild_site.',
    effect: 'LIVE. The whole site changes look after the rebuild.', returns: '`publishId`, `summary`, `warnings`, `status` (`queued`, `publishing` or `live`), `jobId`, `message`, `check`.', hint: ' Not enforced, just good practice: preview and let the person confirm before publishing a look change.',
    example: { reason: 'The owner approved the new colours.' },
  }),
  m({
    name: 'list_brand_versions', action: 'manage_brand', read: true, path: '/manage/brand/versions', input: none,
    run: (ctx, agent) => { need(agent, 'brand.edit', 'change the brand'); return { items: listBrandVersions(ctx) } },
    summary: 'List earlier saved versions of the brand.',
    what: 'Returns the saved and published brand versions, newest first.', use: 'The person asks what changed in the brand and when.', not: 'You want the current draft (get_brand).',
    returns: '`items` (id, number, kind, summary, createdAt).', example: {},
  }),
  // ------------------------------------------------------------------ page types
  m({
    name: 'get_page_type', action: 'manage_brand', read: true, path: '/manage/page-types/get', input: z.object(I.pageTypeRef).strict(),
    run: (ctx, agent, input) => { need(agent, 'template.read', 'read page types'); const row = pickTemplate(ctx, input); const t = getTemplate(ctx, row.id); return { id: row.id, key: row.key, revision: t.revision, doc: t.doc } },
    summary: 'Read a page type\'s rules: which sections it allows, requires and orders.',
    what: 'Returns the draft rules for one page type (a template), with its revision.', use: 'Before editing or copying a page type.', not: 'You only need the list of keys (list_page_types).',
    returns: '`id`, `key`, `revision`, `doc`.', example: { key: 'campaign' },
  }),
  m({
    name: 'define_page_type', action: 'manage_brand', path: '/manage/page-types/create', input: z.object({ key: z.string().trim().max(40).meta({ description: 'A short key like "campaign": letters, numbers and hyphens, starting with a letter.' }), rules: mcpTemplateRulesSchema.meta({ description: 'The rules (snake_case: schema_version, allowed_blocks, required_blocks, starting_blocks); copy the shape from get_page_type and convert keys.' }), reason }).strict(),
    undo: DRAFT_UNDO,
    run: (ctx, agent, input) => createTemplateDraft(ctx, actorOf(agent), { key: input.key, rules: input.rules }),
    summary: 'Create a new page type (template) as a draft.',
    what: 'Creates a page type with its rules. Not live until publish_page_type.', use: 'The person wants a new kind of page with its own allowed sections.', not: 'You want to change an existing one (update_page_type).',
    effect: 'Saves a DRAFT page type. Nothing is live until publish_page_type.', returns: '`id`, `key`, `label`.', example: { key: 'event', rules: { label: 'Event', allowed_blocks: ['Hero', 'RichText'] }, reason: 'The owner asked for an event page type.' },
  }),
  m({
    name: 'update_page_type', action: 'manage_brand', path: '/manage/page-types/update', input: z.object({ ...I.pageTypeRef, set: z.record(z.string(), z.unknown()).optional().meta({ description: 'Rule fields to set, merged over the draft at the top level.' }), unset: z.array(z.string().max(40)).max(20).optional(), reason }).strict(),
    undo: DRAFT_UNDO,
    run: (ctx, agent, input) => { need(agent, 'template.edit', 'change page types'); const row = pickTemplate(ctx, input); const cur = getTemplate(ctx, row.id); return editTemplate(ctx, actorOf(agent), row.id, cur.revision, merge(cur.doc as unknown as Record<string, unknown>, input.set, input.unset)) },
    summary: 'Change a page type\'s rules (draft).', what: 'Merges `set` over the draft rules and removes `unset` keys, validated like the builder. Not live until publish_page_type.',
    use: 'The person asked to change which sections a page type allows or requires.', not: 'You want it live straight away (follow with publish_page_type).',
    effect: 'Saves a DRAFT. Nothing is live until publish_page_type.', returns: 'The new `revision` and `doc`.', example: { key: 'campaign', set: { label: 'Campaign page' }, reason: 'The owner asked to rename the type.' },
  }),
  m({
    name: 'publish_page_type', aliases: ['make_page_type_live'], action: 'manage_brand', path: '/manage/page-types/publish', input: z.object({ ...I.pageTypeRef, note, reason }).strict(),
    undo: publishPageTypeUndo,
    run: (ctx, agent, input) => { need(agent, 'template.edit', 'change page types'); const row = pickTemplate(ctx, input); return publishLimited(ctx, agent, () => publishTemplate(ctx, actorOf(agent), row.id, { note: input.note ?? `Published by agent "${agent.token.name}" for its owner.` })) },
    summary: 'Publish a page type draft.', what: 'Runs the same publish as the page type screen, as the token owner.',
    use: 'The person confirmed the page type draft should go live.', not: 'There is no draft.', effect: 'LIVE. The page type changes at once.', returns: '`publishId`, `summary`, `warnings`, `status` (`queued`, `publishing` or `live`), `jobId`, `message`, `check`.',
    example: { key: 'campaign', reason: 'The owner approved the new rules.' },
  }),
  // ------------------------------------------------------------------ plugins
  m({
    name: 'list_plugins', action: 'manage_plugins', read: true, path: '/manage/plugins', input: I.listPlugins,
    run: (ctx, agent) => { need(agent, 'plugin.configure', 'see plugins'); return listPlugins(ctx, actorOf(agent)) },
    summary: 'List installed plugins, their slot, trust label, settings, site CSS and any waiting proposals.',
    what: 'Returns installed plugins with status, slot (section, header or footer), permissions, outside origins, settings and any backend contract (endpoints), plus old proposals waiting for a decision. slot header or footer is a Header / Footer plugin. Use plugin_id on set_header or set_footer to apply one, or null or "" to use the built-in part.', use: 'Before changing a plugin, before writing the backend a block calls, or to find a header or footer plugin.', not: 'You want the plugin store (list_plugin_repository).',
    returns: '`plugins` (each includes `slot`: section, header or footer), `proposals`, `leftovers`.', example: {},
  }),
  m({
    name: 'list_plugin_repository', action: 'manage_plugins', read: true, path: '/manage/plugins/repository', input: I.listRepo,
    run: async (_ctx, agent, input) => { need(agent, 'plugin.install', 'install plugins'); try { return await listRepository(input.repo_url) } catch (e) { return wantsRepo(e) } },
    summary: 'List the plugins offered by the official plugin repository.', what: 'Fetches the signed repository index and lists plugins and versions you can install.',
    use: 'The person asks what plugins are available.', not: 'You have a package of your own files (install_plugin).', returns: '`repo`, `plugins`.', example: {},
  }),
  m({
    name: 'scaffold_plugin', action: 'manage_plugins', read: true, method: 'POST', path: '/manage/plugins/scaffold',
    input: z.object({
      plugin_id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/).meta({ description: 'New package id: a letter, then lowercase letters, numbers or hyphens.', examples: ['acme-note'] }),
      type: z.enum(SCAFFOLD_TYPES).optional().meta({ description: 'block, header or footer. Default block.' }),
      name: z.string().trim().min(1).max(60).optional().meta({ description: 'Display name.' }),
      block: z.string().regex(/^[A-Z][A-Za-z0-9]{0,39}$/).optional().meta({ description: 'Block type, capitalised. Default Note. Only for a block plugin.' }),
      label: z.string().trim().min(1).max(40).optional().meta({ description: 'Add-panel label.' }),
      category: z.enum(SCAFFOLD_CATEGORIES).optional().meta({ description: 'Add-panel category. Default Text.' }),
      heading: z.string().trim().min(1).max(24).optional().meta({ description: 'Optional Add-panel heading of its own.' }),
      description: z.string().trim().max(200).optional().meta({ description: 'One line for people and agents.' }),
    }).strict(),
    run: (_ctx, agent, input) => {
      need(agent, 'plugin.install', 'make plugins')
      return { files: scaffoldPlugin({ id: input.plugin_id, type: input.type, name: input.name, block: input.block, label: input.label, category: input.category, heading: input.heading, description: input.description }) }
    },
    summary: 'Start a new plugin: returns the files of a minimal block, header or footer package.',
    what: 'Same files as npx create-skewstone-plugin. Pass type header or footer for a Header / Footer plugin. Omit type for a block. Saves nothing.',
    use: 'No installed or repository plugin does what is wanted.', not: 'One already does.',
    returns: '`files` (path to text). Edit, validate_plugin, then install_plugin.', example: { plugin_id: 'acme-note', block: 'Note', category: 'Text' },
  }),
  m({
    name: 'validate_plugin', action: 'manage_plugins', read: true, method: 'POST', path: '/manage/plugins/validate', input: z.object({ files: I.installPlugin.shape.files }).strict(),
    run: async (_ctx, agent, input) => {
      need(agent, 'plugin.install', 'make plugins')
      const files = Object.fromEntries(Object.entries(input.files).filter(([path]) => path !== 'README.md'))
      const checked = checkPluginFiles(files)
      if (!checked.ok) return { ok: false, issues: checked.issues }
      try {
        const prepared = await preparePluginArchive(packFiles(files), null)
        return { ok: true, pluginId: prepared.manifest.id, version: prepared.manifest.version, blocks: prepared.manifest.blocks.map((b) => `${prepared.manifest.id}/${b.type}`), trust: 'self', warnings: prepared.warnings }
      } catch (error) {
        if (error instanceof AppError) return { ok: false, issues: error.fields?.length ? error.fields : [{ path: '', message: error.message }] }
        throw error
      }
    },
    summary: 'Check plugin files without installing them.',
    what: 'The checks and test render install runs. Saves nothing; never signs.',
    use: 'After scaffold_plugin or an edit.', not: 'Installing now (install_plugin checks too).',
    returns: '`ok`, then `issues` or `pluginId`, `version`, `blocks`, and `warnings` when CSS uses a screen width that is not 480, 700, 1024 or 1200px.', example: { files: { 'plugin.json': '{"id":"acme-note"}', 'note.html': '<p>Hi</p>' } },
  }),
  m({
    name: 'install_plugin', action: 'manage_plugins', path: '/manage/plugins/install', input: I.installPlugin,
    undo: installPluginUndo,
    run: (ctx, agent, input) => installPluginArchive(ctx, actorOf(agent), packFiles(input.files), null, { trustScripts: input.trust_scripts, confirmOrigins: input.confirm_origins }),
    summary: 'Install a declarative plugin from text files, as a self-installed plugin.',
    what: 'Packs the files and installs them the same way Settings, Plugins does (it checks the manifest and test-renders every block). Marked "Self-installed". Shipped scripts return needs_trust until trust_scripts. Outside origins need confirm_origins, or an operator (pending_owner) if the site turned that off.',
    use: 'The person gave you a plugin\'s files and asked you to install it.', not: 'The package has files other than json, html, css, svg, js, or more than 32 text files or 512 KiB. A person uploads that in Settings, Plugins.',
    effect: 'LIVE. The plugin is installed and, unless it needs an operator, turned on. Its sections are allowed on every page type straight away (no update_page_type needed); a page type with unpublished changes is skipped and listed.', returns: '`status` (enabled, needs_trust, needs_origin_confirm or pending_owner), `pluginId`, `version`, `pageTypes` (`allowed` keys, `skipped` with reasons) when enabled.',
    hint: HINT_SECURITY, example: { files: { 'plugin.json': '{"id":"acme-note"}', 'note.html': '<section>Hello</section>' }, reason: 'The owner asked for a note section.' },
  }),
  m({
    name: 'install_plugin_from_repository', action: 'manage_plugins', path: '/manage/plugins/install-from-repository', input: I.installFromRepo,
    undo: installPluginUndo,
    run: async (ctx, agent, input) => { try { return await installFromRepository(ctx, actorOf(agent), { id: input.plugin_id, version: input.version, repoUrl: input.repo_url, trustScripts: input.trust_scripts, confirmOrigins: input.confirm_origins }) } catch (e) { return wantsRepo(e) } },
    summary: 'Install a plugin from the signed plugin repository.', what: 'Downloads, verifies the signature and installs the named version, the same as the Install button. trust_scripts and confirm_origins work as in install_plugin.',
    use: 'The person chose a plugin from list_plugin_repository.', not: 'You have your own files (install_plugin).', effect: 'LIVE. The plugin is installed, and its sections are allowed on every page type straight away (new sections only on an upgrade).', returns: '`status` (enabled, needs_trust, needs_origin_confirm or pending_owner), `pluginId`, `version`, `pageTypes` (`allowed`, `skipped`) when enabled.',
    hint: HINT_SECURITY, example: { plugin_id: 'faq-accordion', version: '1.0.0', reason: 'The owner chose the FAQ plugin.' },
  }),
  m({
    name: 'set_plugin_enabled', action: 'manage_plugins', path: '/manage/plugins/enabled', input: z.object({ plugin_id: I.pluginRef, enabled: z.boolean(), reason }).strict(),
    undo: setPluginEnabledUndo,
    run: (ctx, agent, input) => (input.enabled ? enablePlugin(ctx, actorOf(agent), input.plugin_id) : disablePlugin(ctx, actorOf(agent), input.plugin_id)),
    summary: 'Turn a plugin on or off.', what: 'Enables or disables an installed plugin. Pages using its sections are rebuilt.',
    use: 'The person asked to switch a plugin on or off.', not: 'You want to remove it (remove_plugin).', effect: 'LIVE. Public pages are rebuilt.', returns: '`status`, `pluginId`, `version`.',
    example: { plugin_id: 'faq-accordion', enabled: false, reason: 'The owner asked to switch it off.' },
  }),
  m({
    name: 'remove_plugin', action: 'manage_plugins', path: '/manage/plugins/remove', input: z.object({ plugin_id: I.pluginRef, reason }).strict(),
    undo: removePluginUndo,
    run: (ctx, agent, input) => uninstallPlugin(ctx, actorOf(agent), input.plugin_id),
    summary: 'Uninstall a plugin. Its stored settings are kept until removed.', what: 'Uninstalls the plugin. Sections that use it stay in drafts but stop rendering.',
    use: 'The person asked to remove a plugin.', not: 'You only want it off for now (set_plugin_enabled).', effect: 'LIVE. The plugin is removed.', returns: 'The result of the uninstall.', hint: HINT_DESTRUCTIVE,
    example: { plugin_id: 'faq-accordion', reason: 'The owner no longer uses it.' },
  }),
  m({
    name: 'save_plugin_settings', action: 'manage_plugins', path: '/manage/plugins/settings', input: z.object({
      plugin_id: I.pluginRef,
      settings: z.record(z.string(), z.unknown()).meta({ description: 'Setting values by key, as listed in list_plugins. Keys you leave out stay as they are. null clears a key. A field with a default then uses that default. A list you send replaces that whole list.' }),
      confirm_origins: z.boolean().optional().meta({ description: 'True once the person agrees to a new https address this save would let the published page call.' }),
      reason,
    }).strict(),
    undo: savePluginSettingsUndo,
    run: (ctx, agent, input) => savePluginSettings(ctx, actorOf(agent), input.plugin_id, input.settings, input.confirm_origins === true),
    summary: 'Save a plugin\'s settings.', what: 'Validates and saves setting values for one plugin. Keys left out of settings stay. null clears a key, and a field with a default then uses that default. A new https address needs confirm_origins, unless an owner is saving it. Public pages that use it are rebuilt.',
    use: 'The person asked to change a plugin setting.', not: 'The setting is not in list_plugins for that plugin.', effect: 'LIVE when the values are stored, and public pages are rebuilt. Not live while a new address still needs allowing.', returns: 'The saved settings. When the settings add a backend address that has not been allowed yet, nothing is saved and it returns status "needs_origin_confirm" with the origins an admin must allow. Do not report that change as live.',
    example: { plugin_id: 'acme-note', settings: { greeting: 'Hello' }, reason: 'The owner asked to change the greeting.' },
  }),
  m({
    name: 'check_plugin_endpoint', action: 'manage_plugins', read: true, method: 'POST', path: '/manage/plugins/check-endpoint',
    input: z.object({ plugin_id: z.string(), name: z.string(), body: z.record(z.string(), z.unknown()) }).strict(),
    run: () => { throw new Error('check_plugin_endpoint is not bound') },
    summary: 'Check a plugin backend reply.',
    what: 'Checks JSON you already fetched against one endpoints contract from list_plugins. Call the saved address yourself, omit credentials, and do not follow a redirect. This tool does not fetch.',
    use: 'You have a reply from the saved address and want to know if it matches the contract.',
    not: 'You want this tool to call the address. It will not.',
    returns: '`{ ok: true }` or `{ ok: false, issues }`.',
    example: { plugin_id: 'acme-note', name: 'total', body: { raised: 1200 } },
  }),
  m({
    name: 'set_plugin_css', action: 'manage_plugins', path: '/manage/plugins/css', input: z.object({ plugin_id: I.pluginRef, css: z.string().max(PLUGIN_CSS_MAX_BYTES).meta({ description: `CSS the site keeps on top of the plugin package's own, scoped to its blocks. At most ${PLUGIN_CSS_MAX_BYTES.toLocaleString('en-GB')} bytes. An empty string clears it.` }), reason }).strict(),
    undo: setPluginCssUndo,
    run: (ctx, agent, input) => savePluginCss(ctx, actorOf(agent), input.plugin_id, input.css),
    summary: 'Save the site\'s own CSS for a plugin\'s blocks.', what: 'Validates and saves CSS kept on top of the package\'s own CSS, scoped to the plugin\'s blocks, as Settings, Plugins does. Designers and up (the same right as plugin settings). Public pages that use it are rebuilt.',
    use: 'The person asked to restyle a plugin section across the site.', not: 'You want CSS on one section of one page (set_block_css).', effect: 'LIVE. Public pages are rebuilt.', returns: 'The saved CSS.',
    example: { plugin_id: 'acme-note', css: '.note { padding: 2rem; }', reason: 'The owner asked for more space around the note.' },
  }),
  m({
    name: 'set_component_style', action: 'manage_brand', path: '/manage/components/style',
    undo: setComponentStyleUndo,
    input: z.object({
      type: z.string().min(1).max(64).meta({ description: 'Section type from list_components, core or plugin.', examples: ['Quote'] }),
      css: z.string().max(16384).optional().meta({ description: 'CSS for every section of this type. Empty clears it.' }),
      defaults: z.record(z.string(), z.unknown()).optional().meta({ description: 'Default props for new sections of this type; {} clears.' }),
      reason,
    }).strict(),
    run: (ctx, agent, input) => saveComponentSettings(ctx, actorOf(agent), input.type, { css: input.css, defaults: input.defaults }),
    summary: 'Style a section type site-wide, or set its defaults for new sections.',
    what: 'As the Sections screen. CSS is checked and scoped to the type. Defaults must pass its schema; existing sections keep their props.',
    use: 'Restyle all sections of a type, or choose the layout new sections of that type start with.', not: 'One section (set_block_css).', effect: 'LIVE when CSS changes: public pages are rebuilt.', returns: 'Saved `css`, `defaults`, `rebuilding`.',
    example: { type: 'Quote', css: 'blockquote { font-style: italic; }', reason: 'The owner asked for italic quotes.' },
  }),
  m({
    name: 'remove_plugin_data', action: 'manage_plugins', path: '/manage/plugins/remove-data', input: z.object({ plugin_id: I.pluginRef, confirm: z.string().meta({ description: 'The exact phrase "remove plugin data".' }), reason }).strict(),
    undo: exemptUndo('Irreversible: permanently deletes leftover plugin data after confirm phrase.'),
    run: (ctx, agent, input) => removePluginData(ctx, actorOf(agent), input.plugin_id, input.confirm),
    summary: 'Delete the leftover data of an uninstalled plugin.', what: 'Permanently deletes the stored settings of a plugin that is no longer installed. Needs the confirm phrase.',
    use: 'The person asked to clear a removed plugin\'s data.', not: 'The plugin is still installed.', effect: 'LIVE. The data is deleted for good.', returns: 'The result.', hint: HINT_DESTRUCTIVE,
    example: { plugin_id: 'acme-note', confirm: 'remove plugin data', reason: 'The owner asked to clear it.' },
  }),
  m({
    name: 'decide_plugin', action: 'manage_plugins', path: '/manage/plugins/decide', input: z.object({ id: ident('A proposal id (pplp_…) or an installed plugin id waiting for an operator.', 'acme-note'), decision: z.enum(['approve', 'reject']), reason }).strict(),
    undo: decidePluginUndo,
    run: async (ctx, agent, input) => (input.decision === 'approve' ? approvePlugin(ctx, actorOf(agent), input.id) : rejectPluginProposal(ctx, actorOf(agent), input.id)),
    summary: 'Approve or reject a waiting plugin: an old proposal, or a plugin that asks for outside origins.',
    what: 'Approving installs an old proposal, or turns on a plugin waiting for an operator (that needs an operator owner). Rejecting applies to proposals.',
    use: 'list_plugins shows something waiting and the person said what to do.', not: 'Nothing is waiting.', effect: 'LIVE. The plugin is installed or turned on.', returns: 'The result.', hint: HINT_SECURITY,
    example: { id: 'acme-note', decision: 'approve', reason: 'The owner reviewed the outside origins.' },
  }),
  // ------------------------------------------------------------------ redirects and embeds
  m({
    name: 'list_redirects', action: 'manage_redirects', read: true, path: '/manage/redirects', input: none,
    run: (ctx, agent) => { need(agent, 'redirect.manage', 'manage redirects'); return { items: listRedirects(ctx) } },
    summary: 'List the site\'s redirects.', what: 'Returns every redirect: from, to and status code.', use: 'Before adding or removing a redirect.', not: 'You want to take a page offline (unpublish_page can add one).',
    returns: '`items`.', example: {},
  }),
  m({
    name: 'create_redirect', action: 'manage_redirects', path: '/manage/redirects/create', input: I.createRedirect,
    undo: createRedirectUndo,
    run: (ctx, agent, i) => createRedirect(ctx, actorOf(agent), { fromPath: i.from_path, toPath: i.to_path, statusCode: i.status_code }),
    summary: 'Add a redirect from an old address to a new one.', what: 'Creates a 301 (default) or 302 redirect. Loops and the home page are refused.',
    use: 'The person moved or removed a page and wants the old address to forward.', not: 'The address is still a live page.', effect: 'LIVE. The redirect works after the next rebuild.', returns: 'The redirect.',
    example: { from_path: '/old', to_path: '/new', reason: 'The owner renamed the page.' },
  }),
  m({
    name: 'delete_redirect', action: 'manage_redirects', path: '/manage/redirects/delete', input: z.object({ redirect_id: ident('The redirect id from list_redirects.', 'rdr_01K...'), reason }).strict(),
    undo: deleteRedirectUndo,
    run: (ctx, agent, input) => deleteRedirect(ctx, actorOf(agent), input.redirect_id),
    summary: 'Delete a redirect.', what: 'Removes the redirect; the old address then 404s unless a page uses it.', use: 'The person asked to remove a redirect.', not: 'You want to change where it goes (delete and create again).',
    effect: 'LIVE. Applies after the next rebuild.', returns: 'The result.', hint: HINT_DELETE_REDIRECT(), example: { redirect_id: 'rdr_01K...', reason: 'The owner asked to remove it.' },
  }),
  m({
    name: 'list_embeds', action: 'manage_embeds', read: true, path: '/manage/embeds', input: none,
    run: (ctx, agent) => { need(agent, 'embed.read', 'read embeds'); return { items: listEmbeds(ctx) } },
    summary: 'List registered donation forms and embeds.', what: 'Returns each registered embed with its provider, name and config.', use: 'Before adding a donation form to a page (you need its id).', not: 'You want section types (list_components).',
    returns: '`items`.', example: {},
  }),
  m({
    name: 'create_embed', action: 'manage_embeds', path: '/manage/embeds/create', input: I.createEmbed,
    undo: createEmbedUndo,
    run: (ctx, agent, input) => createEmbed(ctx, actorOf(agent), input),
    summary: 'Register an embed or donation form.',
    what: 'Registers an embed for sections. Use provider virtuous for Virtuous CRM (data-vform) and virtuous_raise for Virtuous Raise (data-rd plus data-organizationId). A Raise form defaults to kind donation. Set config.kind to lead for a newsletter or other sign-up.',
    use: 'The person gave you an id or address to register.', not: 'It is already registered (list_embeds).', effect: 'LIVE for sections; pages change only when published.', returns: 'The embed.',
    hint: HINT_SECURITY, example: { provider: 'virtuous_raise', name: 'Raise donation form', config: { formId: '36fcf9de-35e9-4677-a1dc-028df57e538d', organizationId: '41058' }, reason: 'The owner asked to add the Raise donation form.' },
  }),
  m({
    name: 'update_embed', action: 'manage_embeds', path: '/manage/embeds/update', undo: updateEmbedUndo,
    input: z.object({ embed_id: z.string(), kind: z.string(), reason }).strict(),
    run: () => { throw new Error('update_embed is not bound') },
    summary: 'Set a Raise form kind.',
    what: 'Changes a registered Virtuous Raise form between donation and lead. Donation keeps the donation box. Lead draws an ordinary embed. Pages change when they are published again.',
    use: 'The person asked to mark a Raise form as a newsletter or other sign-up, or to put a lead form back to donation.',
    not: 'You want to register a form: create_embed. The embed is not Virtuous Raise.',
    effect: 'LIVE for the registered form. Pages change only when published.',
    returns: '`id`, `kind`.',
    example: { embed_id: 'emb_01K...', kind: 'lead', reason: 'The owner asked to treat the Raise newsletter as a lead form.' },
  }),
  // ------------------------------------------------------------------ pages and media
  m({
    name: 'delete_page', action: 'manage_pages', path: '/manage/pages/delete', input: z.object({ ...pageRef, reason }).strict(),
    undo: deletePageUndo,
    run: (ctx, agent, input) => {
      const p = resolvePage(ctx, input)
      binPage(ctx, actorOf(agent), p.id, { takeOffline: true })
      return { ok: true, page_id: p.id, note: 'The page is in the bin. Undo this change to restore it; list_pages with deleted: true shows the bin.' }
    },
    summary: 'Move a page to the bin (taking it offline if it was live).',
    what: 'Bins the page. A live page goes offline first. Undo with undo_change: restores the prior live version when the old address is free; if the path or parent is taken, comes back as a draft at a free address. List the bin with list_pages deleted: true.',
    use: 'The person asked to delete a page.', not: 'You only want it offline (unpublish_page).',
    effect: 'LIVE. A live page goes offline after the rebuild; the page is in the bin at once.', returns: '`ok`, `page_id`.', hint: HINT_DESTRUCTIVE, example: { path: '/old-event', reason: 'The owner asked to delete the old event page.' },
  }),
  m({
    name: 'restore_page_from_bin', action: 'manage_pages', path: '/manage/pages/restore', input: z.object({ page_id: ident('The page in the bin, from list_pages with deleted true.', 'pg_01K'), reason }).strict(),
    undo: exemptUndo('Undoes the delete_page snapshot. The undo row is that undo, not a second snapshot.'),
    run: (ctx, agent, input) => GuiContent.restorePageFromBin(ctx, agentPrincipal(agent, 'rest'), input),
    summary: 'Restore a page from the bin by undoing its delete.',
    what: 'Finds the published delete_page snapshot for this page and undoes it, the same undo undo_change runs for a snapshot. undo_change only undoes a change the caller owns. This finds the row from the page id, for anyone who may restore from the bin. If the old address is taken, the page comes back as a draft at a free address.',
    use: 'The person asks to bring a binned page back.',
    not: 'You deleted it yourself and have the change id: undo_change is the same undo. Or the page was purged: there is no snapshot left.',
    before: 'The page is in the bin. list_pages with deleted true shows it.',
    effect: 'Needs page.restoreFromBin, as in the builder. Undoes delete_page. A free address republishes the prior live version. A taken address comes back as a draft. This op does not write its own snapshot.',
    returns: '`ok`, `page`, `moved`, `page_id`, `undo_change_id`, `original_change_id`.',
    errors: { conflict: 'No undoable delete remains, or the page was published again since.' },
    example: { page_id: 'pg_01K', reason: 'The owner asked to bring the events page back.' },
    exampleNote: 'The builder calls the same op and omits reason.',
  }),
  m({
    name: 'unpublish_page', action: 'manage_pages', path: '/manage/pages/unpublish', input: z.object({ ...pageRef, redirect_to: z.string().max(300).nullable().optional().meta({ description: 'Optionally forward the old address here.' }), reason }).strict(),
    undo: unpublishPageUndo,
    run: (ctx, agent, input) => { const p = resolvePage(ctx, input); return unpublishPage(ctx, actorOf(agent), p.id, input.redirect_to ?? null, `Unpublished by agent "${agent.token.name}" for its owner.`) },
    summary: 'Take a live page offline, optionally forwarding its address.', what: 'The page stays as a draft. Optionally adds a redirect. Undo republishes it through the normal publish path.', use: 'The person asked to take a page down but keep it.', not: 'You want to delete it (delete_page).',
    effect: 'LIVE. The page goes offline after the rebuild.', returns: 'The result.', hint: HINT_DESTRUCTIVE, example: { path: '/summer-sale', reason: 'The sale is over.' },
  }),
  m({
    name: 'list_page_versions', action: 'manage_pages', read: true, path: '/manage/pages/versions', input: z.object({ ...pageRef }).strict(),
    run: (ctx, agent, input) => { need(agent, 'page.read', 'read pages'); return { items: listVersions(ctx, resolvePage(ctx, input).id) } },
    summary: 'List the saved versions of a page.', what: 'Returns the page\'s versions, marking the live one and the draft.', use: 'The person wants to see or go back to an older version.', not: 'You want the current content (get_page).', returns: '`items`.', example: { path: '/about' },
  }),
  m({
    name: 'restore_page_version', action: 'manage_pages', path: '/manage/pages/restore-version', input: z.object({ ...pageRef, version_id: I.pageVersion, reason }).strict(),
    undo: DRAFT_UNDO,
    run: (ctx, agent, input) => restoreVersion(ctx, actorOf(agent), resolvePage(ctx, input).id, input.version_id),
    summary: 'Restore an older version of a page as the new draft.', what: 'Copies the old version over the draft. Publish it with a change or the page screen.', use: 'The person asked to go back to an earlier version.', not: 'You want to undo an agent change (undo_change).',
    effect: 'Saves a DRAFT. Not live until published.', returns: 'The result.', example: { path: '/about', version_id: 'ver_01K...', reason: 'The owner preferred the old wording.' },
  }),
  m({
    name: 'delete_media', action: 'manage_media', path: '/manage/media/delete', input: deleteMediaInput,
    undo: deleteMediaUndo,
    run: () => {
      throw new AppError('internal', 'delete_media runs through its defined operation.')
    },
    summary: 'Move a photo to the media bin.', what: 'Bins the photo; the library no longer offers it. Undo with undo_change. List the bin with list_media deleted: true.', use: 'The person asked to delete a photo.', not: 'You only want to fix its alt text (set_alt_text).',
    effect: 'LIVE. The photo leaves the library at once.', returns: '`{ ok: true, media_id }`.', hint: HINT_DESTRUCTIVE, example: { media_id: 'med_01K...', reason: 'The owner asked to delete it.' },
  }),
  // ------------------------------------------------------------------ site parts, releases, audit, memory
  m({
    name: 'add_site_part', action: 'manage_pages', path: '/manage/site-parts/add', input: I.createSitePart,
    undo: DRAFT_UNDO,
    run: (ctx, agent, input) => addSitePart(ctx, actorOf(agent), { kind: input.kind, label: input.label }),
    summary: 'Add a header, footer, menu or banner (a draft until edited and published).',
    what: 'Creates a header, a footer, a menu or a banner. A site has one header and one footer; a second is a conflict. Leave the label out for a header or footer to use Header or Footer. A menu key comes from the name. A banner key starts at main.',
    use: 'The site has no header or footer yet, or the person wants another menu or a banner.',
    not: 'That part already exists and only needs an edit (set_header, set_footer, the menu tools or set_banner).',
    effect: 'Saves a DRAFT part. Not live until a change that uses it is published.',
    returns: '`id`, `key`.',
    errors: { conflict: 'This site already has a header or a footer.', validation_failed: 'A menu or a banner needs a name.', forbidden: 'The owner may not add site parts.' },
    example: { kind: 'header', reason: 'The owner asked for a header.' },
  }),
  m({
    name: 'list_releases', action: 'rollback_site', read: true, path: '/manage/releases', input: none,
    run: (ctx, agent) => { need(agent, 'release.read', 'see releases'); return { items: listReleases(ctx) } },
    summary: 'List recent site releases (what has been live).', what: 'Returns the last 50 releases with state and time.', use: 'Before rolling the site back.', not: 'You want one page\'s history (list_page_versions).', returns: '`items`.', example: {},
  }),
  m({
    name: 'rebuild_site', action: 'rollback_site', path: '/manage/releases/rebuild', input: z.object({ reason }).strict(),
    undo: exemptUndo('Re-renders the live pages into a new release. Reverse it with rollback_site.'),
    run: () => {
      throw new AppError('internal', 'rebuild_site runs through its defined operation.')
    },
    summary: 'Re-render every live page into a new release.',
    what: 'Queues the same rebuild a settings save queues. The worker writes a new release from the versions that are already live. Drafts, approvals and content stay as they are.',
    use: 'A server release changed how pages render and the live site should pick it up, or the live pages look stale against their published versions.',
    not: 'There is a draft to publish. publish_change, publish_page and publish_brand send that.',
    effect: 'LIVE. The public pages are re-rendered after the job finishes. rollback_site goes back to the previous release.',
    returns: '`rebuilding` (true when this call queued the job).',
    errors: { invalid_state: 'The site has never been published, so there is nothing to re-render.', forbidden: 'Only an admin can re-render the live site.', rate_limited: 'This token hit the server publish ceiling. Wait the seconds it says.' },
    example: { reason: 'A server release changed how pages render.' },
  }),
  m({
    name: 'rollback_site', action: 'rollback_site', path: '/manage/releases/rollback', input: z.object({ release_id: ident('The release id from list_releases.', 'rel_01K...'), reason }).strict(),
    undo: exemptUndo('Emergency whole-site rollback; reverse by rolling forward to a later release.'),
    run: async (ctx, agent, input) => rollbackSite(ctx, actorOf(agent), input.release_id, input.reason),
    summary: 'Roll the whole live site back to an earlier release.', what: 'Switches the live site to the chosen earlier release at once. Every page goes back, not only one.',
    use: 'Something broke across the site and the person asked for an emergency rollback.', not: 'One page is wrong (restore_page_version or undo_change).', effect: 'LIVE. The whole site changes at once.', returns: 'The new release.',
    hint: HINT_DESTRUCTIVE, example: { release_id: 'rel_01K...', reason: 'The owner asked to roll back after a broken publish.' },
  }),
  m({
    name: 'read_audit_log', action: 'read_audit', read: true, path: '/manage/audit', input: I.audit,
    run: (ctx, agent, input) => listAudit(ctx, actorOf(agent), { page: input.page ?? 1, pageSize: input.page_size ?? 25, targetType: input.target_type, targetId: input.target_id, actorId: input.actor_id }),
    summary: 'Read the audit log: who changed what, and whether a person, the assistant or a token did.',
    what: 'Returns audit events newest first. Events made by an agent carry the token name in `details.agent`.', use: 'The person asks who changed something.', not: 'You want a page\'s content history (list_page_versions).',
    returns: '`items`, `page`, `pageSize`, `total`.', example: { target_type: 'page', page_size: 10 },
  }),
  m({
    name: 'list_memory', action: 'manage_memory', read: true, path: '/manage/memory', input: none,
    run: (ctx, agent) => ({ items: listMemory(ctx, actorOf(agent)) }),
    summary: 'List the assistant\'s saved memory (site and the owner\'s own).', what: 'Returns the short notes the builder assistant keeps about this site and its owner.', use: 'The person asks what the assistant remembers.', not: 'You want site voice (get_site) or the personality (get_soul).', returns: '`items`.', example: {},
  }),
  m({
    name: 'add_memory', aliases: ['remember'], action: 'manage_memory', path: '/manage/memory/add', input: I.addMemory,
    undo: addMemoryUndo,
    run: (ctx, agent, input) => ({ entry: addMemory(ctx, actorOf(agent), { scope: input.scope, text: input.text }) }),
    summary: 'Save a short note in the assistant\'s memory.', what: 'Saves a note of up to 300 characters. Site notes need an admin owner.', use: 'The person asked you to remember something for the assistant.', not: 'It is how the assistant talks (update_soul) or how published words should sound (update_site_voice).',
    effect: 'LIVE. Saved at once; the assistant reads it from now on.', returns: '`entry`.', example: { scope: 'site', text: 'We say "supporters", not "donors".', reason: 'The owner asked to remember this.' },
  }),
  m({
    name: 'delete_memory', action: 'manage_memory', path: '/manage/memory/delete', input: z.object({ memory_id: ident('The id from list_memory.', 'mem_01K...'), reason }).strict(),
    undo: deleteMemoryUndo,
    run: (ctx, agent, input) => { deleteMemory(ctx, actorOf(agent), input.memory_id); return { ok: true } },
    summary: 'Delete a memory note.', what: 'Removes one saved note.', use: 'The person asked to forget something.', not: 'You want to change it (delete and add again).', effect: 'LIVE. Removed at once.', returns: '`{ ok: true }`.', example: { memory_id: 'mem_01K...', reason: 'The owner asked to forget it.' },
  }),
  // ------------------------------------------------------------------ operator
  m({
    name: 'list_install_sites', action: 'operator', read: true, path: '/manage/install/sites', input: none,
    run: () => {
      throw new Error('list_install_sites runs through defineOperation.')
    },
    summary: 'Operator only: every site on this install, including archived, with host and last publish.',
    what: 'The Global, Sites list. Includes archived sites. list_sites stays the switcher and leaves archived sites out. A token limited to named sites sees only those sites.',
    use: 'An operator asks which sites exist, whether one is archived, or when a site last went live.', not: 'The switcher list of sites the person can open (list_sites). Creating a site (create_site).',
    returns: '`sites` (id, slug, name, status, primaryHost, lastPublishedAt).', example: {},
  }),
  m({
    name: 'set_site_status', action: 'operator', path: '/manage/install/sites/status', input: z.object({
      site_id: z.string().trim().min(1).max(80).meta({ description: 'The site id from list_install_sites.', examples: ['site_01K'] }),
      status: z.enum(['active', 'archived']).meta({ description: 'archived takes the site off the public host and the switcher. active puts it back.' }),
      reason,
    }).strict(),
    undo: exemptUndo('Archive keeps the files. Restore with status active.'),
    run: () => {
      throw new Error('set_site_status runs through defineOperation.')
    },
    summary: 'Operator only: archive a site or put it back. Files are kept.',
    what: 'Sets sites.status to archived or active. The public host stops resolving when archived, and returns when restored. Memberships and tokens stay. The last active site cannot be archived. A token limited to named sites may change only those sites.',
    use: 'An operator asked to take a site offline without deleting it, or to put an archived site back.', not: 'Deleting a site. Creating a site (create_site).',
    effect: 'LIVE. The edge config is rewritten in the same call. Not undoable through undo_change.',
    returns: 'The site row: id, slug, name, status, primaryHost, lastPublishedAt.',
    example: { site_id: 'site_01K', status: 'archived', reason: 'The owner asked to take this site offline.' },
  }),
  m({
    name: 'get_system_status', action: 'operator', read: true, path: '/manage/system', input: none,
    run: () => {
      throw new Error('get_system_status runs through defineOperation.')
    },
    summary: 'Operator only: server version, disk, last backup, and one row per site.',
    what: 'The same status Global, System shows. databasePath is the data directory this process is using, not one site\'s database file. Per-site database size, job queue, recent failures and last publish are in sites. A token limited to named sites sees only those site rows.',
    use: 'The owner is an operator and asks how the server is doing.', not: 'The owner is not an operator (it refuses).',
    returns: 'Version, disk, databasePath (the data directory), last backup, root domain, Cloudflare zone, and sites.', example: {},
  }),
  m({
    name: 'list_backups', action: 'manage_backups', read: true, path: '/manage/backups', input: none,
    run: (ctx, agent) => listBackups(ctx, actorOf(agent)),
    summary: 'Operator only: backup settings, recent backup runs and the stored backup folders.', what: 'The same list Global, Backups shows. Returns the backup folder and encryption setting, the last runs (ok, failed or skipped, with the reason) and the backup folders on disk, newest first.', use: 'The owner is an operator and asks when the last backup ran or whether it worked.', not: 'The owner is not an operator (it refuses). You want to restore one: restoring is an offline command (npm run backup -- restore) for people too.',
    returns: '`settings`, `runs`, `banner`, `stored`.', example: {},
  }),
  m({
    name: 'create_backup', action: 'manage_backups', path: '/manage/backups/create', input: withReason,
    undo: exemptUndo('Filesystem backup side effect; does not change site content.'),
    run: (ctx, agent) => startBackup(ctx, actorOf(agent)),
    summary: 'Operator only: start a backup now.', what: 'Queues an install-wide backup job, the same as Global, Backups. Use get_job to follow it.', use: 'The owner is an operator and asked for a backup before a risky change.', not: 'The owner is not an operator (it refuses). A backup just ran (list_backups).', effect: 'Queues an install-wide backup to the backup folder (encrypted if that is turned on). Nothing on the site changes.', returns: '`jobId`.', example: { reason: 'The owner wants a backup before the rebrand.' },
  }),
  m({
    name: 'create_backup_key', action: 'manage_backups', path: '/manage/backups/key',
    input: mcpSnakeSchema(z.object({
      replace: z.boolean().optional().meta({ description: 'True to replace the existing key. Older encrypted backups still need the old key.' }),
      reason,
    }).strict()),
    revokesCredential: true,
    undo: exemptUndo('Security: backup key is shown once and replaces any prior key.'),
    run: (ctx, agent, input) => GuiSite.backupKey(ctx, agentPrincipal(agent, 'rest'), { replace: input.replace }),
    summary: 'Operator only: create or replace the backup encryption key.',
    what: 'Returns the key once, the same way Global, Backups does. Only a fingerprint is stored in the audit log. The key itself is stored encrypted and is not shown again.',
    use: 'The owner is an operator and asked for a backup key, or to replace the one they have.',
    not: 'The owner is not an operator (it refuses). You only want to turn encryption on (update_backup_settings).',
    effect: 'LIVE. The key is stored at once. Replacing an existing key needs replace.',
    returns: '`key` (shown once), `fingerprint`, `replaced` (the previous fingerprint, or null).',
    hint: HINT_SECURITY,
    example: { reason: 'The owner asked for a backup encryption key.' },
  }),
  m({
    name: 'get_job', group: 'content', read: true, path: '/manage/job', input: I.jobId,
    run: (ctx, agent, input) => jobStatus(ctx, actorOf(agent), input.job_id),
    summary: 'Check a background job (a backup, a publish, an email).', what: 'Returns the state of a job you started, a publish that absorbed yours, or, for admins and operators, any job. Status only. A publish reply names this tool in `check` when there is no change id.', use: 'A tool returned a job id and you want to know if it finished.', not: 'You have no job id.',
    returns: '`id`, `kind`, `state`, `attempts`, `lastError`, `runAt`, `finishedAt`.', example: { job_id: 'job_01K...' },
  }),
  m({
    name: 'revoke_all_preview_links',
    action: 'manage_settings',
    path: '/preview-links/revoke-all',
    input: none,
    revokesCredential: true,
    undo: exemptUndo('Revokes a credential; create a new link.'),
    run: (ctx, agent) => {
      need(agent, 'settings.manage', 'revoke every preview link')
      return revokeAllPreviewLinks(ctx, actorOf(agent))
    },
    summary: 'Revoke every preview link on the site.',
    what: 'Admin bulk revoke. Not undoable.',
    use: 'An admin wants every share ended.',
    not: 'One link: revoke_preview_link.',
    effect: 'LIVE. Every active share URL 404s. Not undoable.',
    returns: '`revoked`.',
    example: {},
  }),
  m({
    name: 'admin_undo_change',
    aliases: ['admin_undo_agent_change'],
    action: 'manage_settings',
    path: '/manage/changes/admin-undo',
    input: z
      .object({
        change_id: ident('The published change id to undo (any principal).', 'chg_01K...'),
        reason,
      })
      .strict(),
    undo: exemptUndo('Is the admin undo path for changes; not itself snapshotted.'),
    run: (ctx, agent, input) => adminUndoChange(ctx, actorOf(agent), input.change_id, input.reason),
    summary: 'Undo a published change as an admin (any principal).',
    what: 'Publishes the undo immediately as the admin owner. Bypasses the original token\'s deny rules. Refused if later publishes conflict.',
    use: 'An admin (or admin token) needs to take back another principal\'s published change.',
    not: 'You own the change: use undo_change.',
    effect: 'LIVE. The prior content returns (or new pages go offline). Audited as admin undo.',
    returns: '`undoChangeId`, `published`, `pagesTakenOffline`, `original`.',
    example: { change_id: 'chg_01K...', reason: 'The owner asked to reverse that agent publish.' },
    errors: {
      forbidden: 'Only an admin (settings.manage) may call this. Publishers use undo_change on their own changes.',
      conflict: 'Later publishes touched the same pages; roll the site back or edit anew.',
    },
  }),

  // Builder screens that list_page_types, list_components, list_embeds and list_plugins do not cover.
  m({
    name: 'list_templates', action: 'manage_brand', read: true, path: '/manage/templates', input: none,
    run: (ctx, agent) => GuiBrand.listTemplates(ctx, agentPrincipal(agent, 'rest')),
    summary: 'List page types as the builder does, with live and unpublished flags.',
    what: 'list_page_types is the rules an agent uses to build a page. This is the page-type list on the builder screen: id, key, label, and whether it is live or has a draft.',
    use: 'You need the builder\'s page-type list, including unpublished drafts.', not: 'You need which sections a type allows: list_page_types.',
    returns: '`items`.', example: {},
  }),
  m({
    name: 'list_template_versions', action: 'manage_brand', read: true, path: '/manage/templates/{template_id}/versions',
    input: z.object({ template_id: ident('The page type id from list_templates.', 'tpl_01K...') }).strict(),
    run: (ctx, agent, input) => GuiBrand.listTemplateVersions(ctx, agentPrincipal(agent, 'rest'), input),
    summary: 'List saved versions of one page type.',
    what: 'The history rail for a page type. list_brand_versions is the brand, not a page type.',
    use: 'The person asks what a page type used to allow.', not: 'You want the brand history: list_brand_versions.',
    returns: '`items`.', example: { template_id: 'tpl_01K...' },
  }),
  m({
    name: 'list_component_styles', action: 'manage_brand', read: true, path: '/manage/component-styles', input: none,
    run: (ctx, agent) => GuiPlugins.listComponents(ctx, agentPrincipal(agent, 'rest')),
    summary: 'List section types with the site CSS and defaults from the Sections screen.',
    what: 'list_components is the agent catalogue (purpose, props schema). This is the Sections screen: each type\'s saved CSS, defaults and sample.',
    use: 'Before set_component_style, to see the CSS and defaults already saved.', not: 'You need a section\'s props schema: list_components.',
    returns: '`components`.', example: {},
  }),
  m({
    name: 'embed_screen', action: 'manage_embeds', read: true, path: '/manage/embeds/screen', input: none,
    run: (ctx, agent) => GuiSite.embedScreen(ctx, agentPrincipal(agent, 'rest')),
    summary: 'The Forms screen: embeds plus which providers and hosts are allowed.',
    what: 'list_embeds is the registered embeds. This also returns the allowed providers, extra hosts and whether any host is allowed.',
    use: 'You need the Forms screen, not only the embed ids.', not: 'You only need an embed id: list_embeds.',
    returns: '`items`, `allowedProviders`, `embedHosts`, `embedAnyHost`.', example: {},
  }),
  m({
    name: 'archive_embed', action: 'manage_embeds', path: '/manage/embeds/archive', undo: archiveEmbedUndo,
    input: z.object({ embed_id: ident('The embed id from list_embeds or embed_screen.', 'emb_01K...'), reason }).strict(),
    run: (ctx, agent, input) => GuiSite.archiveEmbed(ctx, agentPrincipal(agent, 'rest'), { embed_id: input.embed_id }),
    summary: 'Archive an embed.', what: 'Soft-deletes a registered embed. It leaves the list. Undo puts it back.',
    use: 'The person asked to archive a form or embed.', not: 'You want to register one: create_embed.',
    effect: 'LIVE. The embed is archived. Undo restores it.', returns: '`ok`.',
    example: { embed_id: 'emb_01K...', reason: 'The owner retired that form.' },
  }),
  m({
    name: 'accept_memory', action: 'manage_memory', path: '/manage/memory/accept', undo: acceptMemoryUndo,
    input: z.object({ memory_id: ident('The memory id from list_memory.', 'mem_01K...'), reason }).strict(),
    run: (ctx, agent, input) => GuiSite.acceptMemory(ctx, agentPrincipal(agent, 'rest'), { memory_id: input.memory_id }),
    summary: 'Accept a proposed memory note.', what: 'Turns a proposal into an active note. A person can accept their own user note. A site note needs an admin.',
    use: 'A proposed note should become part of the assistant\'s memory.', not: 'You want to add a note: add_memory. You want to remove one: delete_memory.',
    effect: 'LIVE. The note becomes active. Undo returns it to proposed.', returns: '`entry`.',
    example: { memory_id: 'mem_01K...', reason: 'The owner accepted this note.' },
  }),
  m({
    name: 'get_agent_alerts', action: 'manage_settings', read: true, path: '/manage/agent-alerts/current', input: none,
    run: (ctx, agent) => GuiAdmin.getAgentAlerts(ctx, agentPrincipal(agent, 'rest')),
    summary: 'Read the agent alert address and events.', what: 'The Settings alert form: address, events, and whether a secret is set. The secret itself is not returned.',
    use: 'Before set_agent_alerts, to see what is configured.', not: 'You want to change it: set_agent_alerts.',
    returns: 'The alert view.', example: {},
  }),
  m({
    name: 'test_agent_alerts', action: 'manage_settings', path: '/manage/agent-alerts/test',
    undo: exemptUndo('External side effect: fires a test webhook; nothing durable to restore.'),
    input: z.object({ reason }).strict(),
    run: (ctx, agent) => GuiAdmin.testAgentAlerts(ctx, agentPrincipal(agent, 'rest')),
    summary: 'Send one test agent alert.', what: 'Queues one test delivery to the configured address. Nothing is stored that undo can restore.',
    use: 'The person wants to see an alert arrive.', not: 'No address is set yet: set_agent_alerts first.',
    effect: 'Sends a test alert. Not undoable.', returns: '`queued` and `jobId`, or an error when no address is set.',
    example: { reason: 'The owner asked to test alerts.' },
  }),
  m({
    name: 'list_ai_models', action: 'manage_settings', read: true, path: '/manage/ai/models', input: none,
    run: (ctx, agent) => GuiAdmin.listAiModels(ctx, agentPrincipal(agent, 'rest')),
    summary: 'List AI models for the Settings picker.', what: 'The model ids the Settings screen offers. Not the model the site is using this minute: that is in settings.',
    use: 'The person asks which models they can pick.', not: 'You want the current settings: get_settings.',
    returns: 'The model list.', example: {},
  }),
  m({
    name: 'update_backup_settings', action: 'manage_backups', path: '/manage/backups/settings', undo: updateBackupSettingsUndo,
    input: z.object({
      dir: z.string().max(500).nullable().optional().meta({ description: 'Backup folder. Null clears it.' }),
      encrypt: z.boolean().optional().meta({ description: 'Encrypt backup archives.' }),
      reason,
    }).strict(),
    run: (ctx, agent, input) => GuiSite.backupSettings(ctx, agentPrincipal(agent, 'rest'), { dir: input.dir, encrypt: input.encrypt }),
    summary: 'Operator only: update the backup folder and encryption.', what: 'Saves install-wide backup settings. The same save as Global, Backups.',
    use: 'The owner is an operator and asked to change where backups go, or whether they are encrypted.', not: 'The owner is not an operator (it refuses). You want a backup now: create_backup. You want a new key: create_backup_key.',
    effect: 'LIVE. Settings change at once. Undo restores the previous folder and encryption flag.', returns: 'The backup status.',
    example: { encrypt: true, reason: 'The owner asked for encrypted backups.' },
  }),
  m({
    name: 'install_plugin_archive', action: 'manage_plugins', path: '/manage/plugins/install-archive', undo: installPluginUndo,
    input: z.object({
      archive_base64: z.string().min(1).meta({ description: 'The plugin .tar.gz, base64, without a data: prefix.' }),
      signature_base64: z.string().min(1).optional().meta({ description: 'Detached signature, base64. Leave out when the archive is unsigned.' }),
      trust_scripts: z.boolean().optional().meta({ description: 'True only once the person agrees this plugin may run its own JavaScript on the public site.' }),
      confirm_origins: z.boolean().optional().meta({ description: 'True once the person agrees to the external addresses the plugin asks for.' }),
      reason,
    }).strict(),
    run: (ctx, agent, input) => GuiInfra.installPluginArchive(ctx, agentPrincipal(agent, 'rest'), {
      archive: Buffer.from(input.archive_base64, 'base64'),
      signature: input.signature_base64 ? Buffer.from(input.signature_base64, 'base64') : null,
      trustScripts: input.trust_scripts,
      confirmOrigins: input.confirm_origins,
    }),
    summary: 'Install a plugin from a .tar.gz you send.', what: 'The builder uploads the file as multipart. A token sends the same bytes base64. Undo removes the plugin.',
    use: 'The person gave you a plugin archive.', not: 'It is in the plugin repository: install_plugin_from_repository.',
    effect: 'LIVE. The plugin is installed. Undo removes it.', returns: 'The install result.',
    example: { archive_base64: 'H4sIAAAAAAAA', reason: 'The owner gave you this plugin archive.' },
  }),
]

// Re-exported so the front door can spread these without a new domain import.
export { SCHEDULE_OPERATIONS } from './schedule-operations'
export { PEOPLE_OPERATIONS } from './people-operations'
export { MAIL_OPERATIONS } from './mail-operations'
export { OIDC_OPERATIONS } from './oidc-operations'

ADMIN_OPERATIONS.push(...(PEOPLE_OPERATIONS as Operation[]))
ADMIN_OPERATIONS.push(...(MAIL_OPERATIONS as Operation[]))
ADMIN_OPERATIONS.push(...(OIDC_OPERATIONS as Operation[]))

function HINT_DELETE_REDIRECT(): string {
  return ' Not enforced, just good practice: say which address will stop forwarding and let the person confirm.'
}

