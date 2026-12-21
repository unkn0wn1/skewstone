// The agent gateway's service layer: what each operation actually does. REST routes and MCP tools both call these
// functions (through operations.ts), so the two doors cannot behave differently. See ADR 0018.
import { youConnection } from '../oauth/token-rules'
import { readComponentCss, readComponentDefaults, withComponentDefaults } from '../components'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { ACTION_LABELS, type AgentAction } from '../../../shared/agent/rules'
import { imageHasAlt } from '../../../shared/image-ref'
import {
  domainOfHref,
  findLinks,
  getAt,
  hrefMatches,
  insertRichText,
  isRichTextValue,
  markdownToRichText,
  pathString,
  replaceText,
  removeLinks,
  replaceLinks,
  richTextToMarkdown,
  searchText,
  type LinkHit,
  type Path,
} from '../../../shared/agent/content'
import { agentSections, type AgentSection } from '../../../shared/agent/page-sections'
import { linksInBlocks, textHitsInBlocks } from '../../../shared/agent/section-hits'
import { listBlockAiSummaries } from '../../../shared/ai/block-guide'
import { propFields } from '../../../shared/blocks/fields'
import { blockPropFields } from '../../../shared/blocks/library'
import { newId } from '../../../shared/ids'
import { findBlock } from '../../../shared/ops-columns'
import type { InternalOp, Op } from '../../../shared/ops'
import { textEditsInBlocks } from './page-text'
import { countOwnLinks, removeLinkOps, replaceLinkOps } from './page-links'
import { applyPropPatch, topLevelPropUpdate } from './prop-patch'
import { sectionsNow } from './sections-now'
import { isSafeHref } from '../../../shared/richtext'
import { can, type Action } from '../../../shared/roles'
import { defaultSitePartDoc, validateSitePartDoc, type MenuDoc, type SitePartDoc, type SitePartKind, type BannerDoc, type FooterDoc, type HeaderDoc } from '../../../shared/site-parts'
import { readSettings } from '../../../shared/settings'
import { brandPacks, pages, sites, siteParts } from '../../db/schema'
import { defaultBrandDoc, type BrandDoc } from '../../../shared/brand'
import { readBrandDoc } from '../brand'
import { siteVoiceText } from '../site-voice'
import type { ServiceCtx } from '../context'
import { audit } from '../audit'
import { AppError, forbidden, notFound } from '../errors'
import type { ActingAs } from '../context'
import { createPage, getPage, listPages, readDoc, requirePage } from '../pages'
import { getTemplateRules, listTemplates } from '../templates'
import { getMedia } from '../media'
import { addSitePart, getSitePart, readSitePartDoc } from '../site-parts'
import {
  changeTargets,
  discardChange,
  evaluateChange,
  refreshChange,
  authorOf,
  requireOwnChange,
  runInChange,
  runInChangeAs,
  sendChange,
  undoChange,
  listChanges,
  type ChangeAuthor,
  type ChangeEvaluation,
  type ChangeHandle,
  type ChangeRow,
} from './changes'
import { changeScreenPath } from './change-screen'
import { DEFAULT_LIMITS, effectiveLimits, tokenRules, tokenSiteScope, type SignedInAgent } from './tokens'
import { publishStatusForJobs } from '../publish-status'

type In<S extends z.ZodType> = z.infer<S>
import * as S from './schemas'

const GATEWAY_VERSION = '1'

/**
 * A suggestion, not a rule (ADR 0005). Points at sitebuilder://guide/design.
 * Site kits are not on the site yet, so this names the brand tools a person already has.
 */
export const DESIGN_HINT =
  'Design is part of the job. Read sitebuilder://guide/design. Before building, agree a look with the person: colours, fonts and shape (edit_brand). Vary section layouts so pages do not all open with a photo hero and a grid of boxed cards. When a default does not suit the brand, change it: edit_brand customCss for the whole site, set_component_style for every section of a type, set_block_css for one section. Layouts switch at 480, 700, 1024 and 1200px. Keep text contrast and visible focus; the publish checks still run.'

/** The draft look Brand and Design shows, plus which section types have CSS on the Sections screen. Read-only: it does not create a brand. */
export function designState(ctx: ServiceCtx) {
  const doc = draftBrand(ctx)
  const css = doc.customCss ?? ''
  return {
    theme: doc.theme,
    shape: doc.shape ?? null,
    fonts: {
      body: doc.fonts.body,
      heading: doc.fonts.heading,
      hosted: doc.fonts.hosted ?? [],
    },
    site_css_bytes: Buffer.byteLength(css, 'utf8'),
    types_with_css: Object.keys(readComponentCss(ctx)),
  }
}

function draftBrand(ctx: ServiceCtx): BrandDoc {
  const pack = ctx.db.select().from(brandPacks).where(eq(brandPacks.siteId, ctx.siteId)).get()
  return pack ? readBrandDoc(ctx, pack) : defaultBrandDoc()
}

// ---------------------------------------------------------------------------------------------------------------------
// Shared helpers

/**
 * A plugin author may say a block is not meant for agents, or name props best left to a person. That is a
 * suggestion for the AI to weigh (shown by get_page and list_components), never a refusal: an agent has its owner's access.
 */
function pluginHint(ctx: ServiceCtx, type: string): string | undefined {
  const plugin = ctx.registry.get(type)?.plugin
  if (!plugin) return undefined
  const hints: string[] = []
  if (!plugin.writable) hints.push('The plugin author marked this block as not meant for agents. Good practice (not enforced): check with the person before you change it.')
  if (plugin.agentNever?.length) hints.push(`The plugin author suggests leaving these props to a person: ${plugin.agentNever.join(', ')}. Good practice, not enforced.`)
  return hints.length ? hints.join(' ') : undefined
}

function origin(ctx: ServiceCtx): string | null {
  const domain = ctx.db.select({ d: sites.primaryDomain }).from(sites).where(eq(sites.id, ctx.siteId)).get()?.d
  return domain ? `https://${domain}` : null
}

export function resolvePage(ctx: ServiceCtx, ref: { page_id?: string; path?: string }) {
  if (ref.page_id) return requirePage(ctx, ref.page_id)
  if (ref.path) {
    const path = ref.path.length > 1 ? ref.path.replace(/\/+$/, '') : ref.path
    const row = ctx.db.select().from(pages).where(and(eq(pages.siteId, ctx.siteId), eq(pages.path, path), isNull(pages.deletedAt))).get()
    if (!row) throw new AppError('not_found', `No page has the address ${ref.path}. Use list_pages or search_content to find the right one.`)
    return row
  }
  throw new AppError('validation_failed', 'Give page_id or path.', [{ path: 'page_id', message: 'Give page_id or path.' }])
}

function allPages(ctx: ServiceCtx) {
  return ctx.db.select().from(pages).where(and(eq(pages.siteId, ctx.siteId), isNull(pages.deletedAt))).all()
}

function allParts(ctx: ServiceCtx) {
  return ctx.db.select().from(siteParts).where(eq(siteParts.siteId, ctx.siteId)).all()
}

function maybeFindPart(ctx: ServiceCtx, kind: SitePartKind, key?: string) {
  const parts = allParts(ctx).filter((p) => p.kind === kind && (!key || p.key === key))
  return parts.sort((a, b) => (a.key === 'main' ? -1 : b.key === 'main' ? 1 : a.key.localeCompare(b.key)))[0] ?? null
}

function draftDoc<T extends SitePartDoc>(ctx: ServiceCtx, existing: ReturnType<typeof maybeFindPart>, kind: SitePartKind): T {
  return structuredClone(existing ? readSitePartDoc(ctx, existing) : defaultSitePartDoc(kind)) as T
}

/** Validate first, then create a missing header or footer inside the change so a bad input leaves no row. */
function editOrCreatePart(
  ctx: ServiceCtx,
  agent: SignedInAgent,
  existing: { id: string } | null,
  kind: 'header' | 'footer',
  action: 'edit_header' | 'edit_footer',
  input: { change_id?: string; reason: string },
  title: string,
  doc: SitePartDoc,
) {
  return runInChange(ctx, agent, { changeId: input.change_id, title, reason: input.reason }, (h) => {
    const partId = existing?.id ?? addSitePart(ctx, agent.actor, { kind }).id
    return h.editPart(partId, action, doc)
  })
}

function findPart(ctx: ServiceCtx, kind: SitePartKind, key?: string) {
  const part = maybeFindPart(ctx, kind, key)
  if (!part) {
    const any = allParts(ctx).some((p) => p.kind === kind)
    if (!any) throw new AppError('not_found', `This site has no ${kind} yet. Create one with add_site_part.`)
    throw new AppError('not_found', `This site has no ${kind} called "${key}". Use get_site_part with kind "${kind}" without a key for the main one.`)
  }
  return part
}

const linkSummary = (h: LinkHit, ctx: ServiceCtx, pathOf: Map<string, string>) => ({
  kind: h.kind,
  href: h.pageId ? (pathOf.get(h.pageId) ?? h.href) : h.href,
  page_id: h.pageId ?? null,
  label: h.label,
  where: pathString(h.path),
  domain: domainOfHref(h.pageId ? (pathOf.get(h.pageId) ?? '/') : h.href, origin(ctx)),
  removable: h.removal.type !== 'unremovable',
  ...(h.removal.type === 'unremovable' ? { why_not_removable: h.removal.reason } : {}),
})

function pathMap(ctx: ServiceCtx): Map<string, string> {
  return new Map(allPages(ctx).map((p) => [p.id, p.path]))
}

// ---------------------------------------------------------------------------------------------------------------------
// Change views

function nextSteps(row: ChangeRow, ev: ChangeEvaluation | null): string[] {
  const id = row.id
  if (row.status === 'open') {
    if (!ev || !ev.targets.length) return ['This change has no edits yet. Make an edit with one of the edit tools, passing change_id so it lands here.']
    if (ev.blocking.length) return [`Fix these problems first: ${ev.blocking.slice(0, 3).map((b) => b.message).join(' | ')}. Then call preview_change again.`, `Or call discard_change with change_id "${id}" to throw it away.`]
    if (ev.targets.every((t) => t.unchanged)) return [`Nothing differs from what is live: the edits are already live. Call discard_change with change_id "${id}" to close it. The live site stays as it is.`]
    if (ev.decision.outcome === 'deny') return [`A rule on this token refuses this change: ${ev.decision.reasons[0]}. Call discard_change with change_id "${id}" and tell the person.`]
    return [`Tell the person what changed, and show the draft with preview_screenshot (change_id "${id}") before you publish. A link with no sign-in is create_preview_link. For a big change or several pages, check with them first. That is a suggestion, not a rule: nothing stops you. When it is right, call publish_change with change_id "${id}". It goes live as the person you act for.`, `Or keep editing (pass change_id) or call discard_change.`]
  }
  if (row.status === 'publishing') return ['Going live now (usually within a few seconds). Call get_change to confirm the status is "published".']
  if (row.status === 'published') return [`It is live. To take it back, call undo_change with change_id "${id}".`]
  if (row.status === 'failed') return ['Publishing failed. A person can retry in the builder. Tell the person and give them the change id.']
  if (row.status === 'undone') return ['This change was undone. The site is back to how it was before it.']
  return []
}

const OUTCOME_LABEL = { publish: 'goes_live', deny: 'refused' } as const

/** The signed-in change screen. Not a preview link: that is create_preview_link, which needs no sign-in. */
export function previewLink(ctx: ServiceCtx, row: Pick<ChangeRow, 'id' | 'status'>) {
  if (row.status === 'discarded') return {}
  const path = changeScreenPath(ctx, row.id)
  const origin = (process.env.SITEBUILDER_ORIGIN ?? '').replace(/\/+$/, '')
  return { draft_preview_path: path, ...(origin ? { draft_preview_url: `${origin}${path}` } : {}), draft_preview_note: 'preview_screenshot with this change_id is a picture of the draft. create_preview_link is a link that needs no sign-in. This path opens the change in the builder and needs their sign-in.' }
}

/** The agent-facing picture of a change. Open changes include what publish_change would do right now. */
export function changeView(ctx: ServiceCtx, agent: SignedInAgent, row0: ChangeRow, evaluation?: ChangeEvaluation) {
  const row = refreshChange(ctx, row0)
  const ev = evaluation ?? (row.status === 'open' && changeTargets(row).length ? evaluateChange(ctx, agent, row) : null)
  const stored = row.decision as { outcome?: string; reasons?: string[]; ruleIds?: string[]; failure?: string; jobIds?: string[] } | null
  const live = row.status === 'publishing' && stored?.jobIds?.length ? publishStatusForJobs(ctx, stored.jobIds, 'get_change') : row.status === 'published' ? { status: 'live' as const, message: 'Live', jobId: stored?.jobIds?.[0] ?? '', check: 'get_change' } : null
  return {
    change: {
      id: row.id,
      title: row.title,
      status: row.status,
      ...(live ? { publish_status: live.status, publish_message: live.message, job_id: live.jobId, check: live.check } : {}),
      reason: row.reason,
      created_at: row.createdAt,
      applied_at: row.appliedAt,
      published_at: row.publishedAt,
      undo_of: row.undoOf,
      ...previewLink(ctx, row),
      targets: (ev?.targets ?? changeTargets(row).map((t) => ({ target: t, summary: '', textChanges: [], facts: null, blocks: undefined, unchanged: false, blocking: [], warnings: [] }))).map((t) => ({
        type: t.target.type,
        id: t.target.id,
        label: t.target.label,
        path: t.target.path ?? null,
        actions: t.target.actions,
        review_id: t.target.reviewId ?? null,
        ...(ev ? { summary: t.summary, unchanged: t.unchanged, stats: t.facts?.stats, text_changes: t.textChanges, section_changes: t.blocks, warnings: t.warnings.map((w) => w.message) } : {}),
      })),
    },
    ...(ev
      ? {
          if_you_publish: {
            outcome: OUTCOME_LABEL[ev.decision.outcome],
            reasons: ev.decision.reasons,
            rules_that_allow: ev.decision.ruleIds,
          },
          problems_to_fix: ev.blocking.map((b) => ({ where: b.path, message: b.message })),
        }
      : {}),
    ...(stored && row.status !== 'open' ? { decision: { outcome: stored.outcome, reasons: stored.reasons, rules: stored.ruleIds, ...(stored.failure ? { failure: stored.failure } : {}) } } : {}),
    next_steps: nextSteps(row, ev),
  }
}

/**
 * What an edit tool returns: the change in brief (one line per page or part), not the whole diff again, so a long
 * build does not repeat every earlier edit in every reply (Spencer, 21 Nov 2026). get_change and preview_change show
 * the full diff. `result` (added by each tool) says what this call did.
 */
export function editView(ctx: ServiceCtx, agent: SignedInAgent, row: ChangeRow) {
  const full = changeView(ctx, agent, row)
  const c = full.change
  const { draft_preview_note: _note, ...link } = previewLink(ctx, row) as Record<string, string>
  return {
    change: {
      id: c.id,
      title: c.title,
      status: c.status,
      see_the_change: 'Call preview_screenshot with this change_id to show the picture. For a link with no sign-in, create_preview_link. Say what changed before you publish.',
      ...link,
      targets: c.targets.map((t) => ({ type: t.type, id: t.id, label: t.label, path: t.path, actions: t.actions, ...('summary' in t ? { summary: t.summary, ...(t.warnings?.length ? { warnings: t.warnings } : {}) } : {}) })),
      full_diff: 'Call get_change or preview_change to see exactly what differs from the live site.',
    },
    ...(full.if_you_publish ? { if_you_publish: { outcome: full.if_you_publish.outcome, reasons: full.if_you_publish.reasons } } : {}),
    ...(full.problems_to_fix?.length ? { problems_to_fix: full.problems_to_fix } : {}),
    next_steps: full.next_steps,
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Read

/**
 * What this token may change: exactly its owner's permissions (shared/roles.ts, the same can() as the builder), so an
 * agent can tell the person up front (Kate's use case). A deny rule on the token can still narrow it (see rules).
 */
const AREAS: { area: string; action: Action }[] = [
  { area: 'pages', action: 'page.edit' },
  { area: 'unpublish_pages', action: 'page.unpublish' },
  { area: 'delete_pages', action: 'page.edit' },
  { area: 'media', action: 'media.upload' },
  { area: 'templates', action: 'template.edit' },
  { area: 'plugin_settings', action: 'plugin.configure' },
  { area: 'plugins', action: 'plugin.install' },
  { area: 'menu', action: 'sitePart.content' },
  { area: 'header', action: 'sitePart.edit' },
  { area: 'footer', action: 'sitePart.content' },
  { area: 'banner', action: 'sitePart.content' },
  { area: 'branding', action: 'brand.edit' },
  { area: 'embeds', action: 'embed.manage' },
  { area: 'redirects', action: 'redirect.manage' },
  { area: 'settings', action: 'settings.manage' },
  { area: 'users', action: 'users.manage' },
  { area: 'agent_tokens', action: 'settings.manage' },
  { area: 'backups', action: 'backups.manage' },
]

function updateAreas(agent: SignedInAgent) {
  const can_update: string[] = []
  const cannot_update: string[] = []
  for (const a of AREAS) {
    if (agent.token.access === 'draft' && can(agent.actor, a.action)) can_update.push(a.area)
    else cannot_update.push(a.area)
  }
  const why = agent.token.access !== 'draft' ? 'This token is read-only.' : `Your owner's role (${agent.actor.role}${agent.actor.isOperator ? ', operator' : ''}) does not allow it in the builder either. Ask someone whose role can.`
  return { can_update, cannot_update, ...(cannot_update.length ? { cannot_update_because: why } : {}) }
}

export function getSite(ctx: ServiceCtx, agent: SignedInAgent) {
  const site = ctx.db.select().from(sites).where(eq(sites.id, ctx.siteId)).get()!
  const token = agent.token
  const rules = tokenRules(token)
  return {
    site: { name: site.name, primary_domain: site.primaryDomain, default_locale: site.defaultLocale, search: { enabled: readSettings(site.settings).search.enabled } },
    you: {
      token_name: token.name,
      access: token.access,
      access_meaning: token.access === 'draft' ? 'You act as the person who owns this token and can do whatever they can do in the builder: draft and publish what they may edit, nothing more. A "deny" rule below can narrow that further.' : 'You can read only. You cannot change anything.',
      acting_for_user_id: agent.actor.id,
      owner_role: agent.actor.role,
      owner_is_operator: agent.actor.isOperator,
      ...updateAreas(agent),
      expires_at: token.expiresAt,
      ...youConnection(token),
      site_scope: tokenSiteScope(ctx, token),
      rules: rules.map((r) => ({ id: r.id, label: r.label, result: r.result, actions: r.actions, targets: r.targets })),
      rate_limits: effectiveLimits(token),
    },
    good_practice: {
      meaning: 'Suggestions, not rules. You act with exactly your owner\'s access, and nothing here is enforced. The person is responsible for what you publish.',
      design: DESIGN_HINT,
    },
    site_voice: siteVoiceText(ctx),
    design: designState(ctx),
    actions: Object.fromEntries((Object.keys(ACTION_LABELS) as AgentAction[]).map((a) => [a, ACTION_LABELS[a]])),
    default_rate_limits: DEFAULT_LIMITS,
    gateway_version: GATEWAY_VERSION,
    start_here: 'Read sitebuilder://guide/overview once, or use a prompt such as take_a_link_down.',
  }
}

export function listPagesFor(ctx: ServiceCtx, input: In<typeof S.listPagesInput>, actor?: ActingAs | null) {
  if (input.deleted) {
    if (!actor || !can(actor, 'page.restoreFromBin')) throw forbidden('You may not see the page bin.')
  }
  const r = listPages(ctx, {
    search: input.query,
    state: input.state,
    template: input.page_type,
    page: input.page,
    pageSize: input.page_size,
    deleted: input.deleted,
  })
  return {
    pages: r.items.map((p) => ({
      page_id: p.id,
      title: p.title,
      path: p.path,
      page_type: p.template,
      state: p.state,
      has_unpublished_changes: p.hasUnpublishedChanges,
      updated_at: p.updatedAt,
      ...(input.deleted ? { deleted_at: p.deletedAt } : {}),
    })),
    page: r.page,
    page_size: r.pageSize,
    total: r.total,
    has_more: r.page * r.pageSize < r.total,
    deleted: !!input.deleted,
    ...(input.deleted ? { note: 'These pages are in the bin. Undo the delete_page change to bring one back.' } : {}),
  }
}

function sectionView(ctx: ServiceCtx, section: AgentSection, paths: Map<string, string>) {
  const block = section.block
  const richText: { prop: string; markdown: string }[] = []
  for (const [prop, value] of Object.entries(section.props)) if (isRichTextValue(value)) richText.push({ prop, markdown: richTextToMarkdown(value) })
  const authored = block.css ?? ''
  const hasCss = authored.trim().length > 0
  return {
    block_id: block.id,
    index: section.index,
    type: block.type,
    label: ctx.registry.get(block.type)?.label ?? block.type,
    ...(section.parentId !== undefined ? { parent_id: section.parentId, column: section.column } : {}),
    ...(pluginHint(ctx, block.type) ? { plugin_author_hint: pluginHint(ctx, block.type) } : {}),
    preview: section.preview,
    props: section.props,
    rich_text: richText,
    links: findLinks(section.props, 'block').map((link) => linkSummary(link, ctx, paths)),
    custom_css: hasCss,
    ...(hasCss ? { css: authored } : {}),
  }
}

export function getPageFor(ctx: ServiceCtx, input: In<typeof S.getPageInput>) {
  const row = resolvePage(ctx, input)
  const { page, doc, revision, template } = getPage(ctx, row.id)
  const paths = pathMap(ctx)
  return {
    page: {
      page_id: page.id,
      title: doc.title,
      path: page.path,
      page_type: page.template,
      state: page.workflowState,
      is_live: !!page.publishedVersionId,
      has_unpublished_changes: !!page.publishedVersionId && page.draftVersionId !== page.publishedVersionId,
      draft_revision: revision,
      seo: doc.seo,
      listing: doc.listing,
      allowed_section_types: template.rules?.allowedBlocks ?? null,
    },
    sections: agentSections(doc.blocks).map((section) => sectionView(ctx, section, paths)),
    note: 'These are the DRAFT contents (what edits will change). If has_unpublished_changes is true, the live page differs from this.',
  }
}

export function getSitePartFor(ctx: ServiceCtx, input: In<typeof S.getSitePartInput>) {
  const part = findPart(ctx, input.kind, input.key)
  const { doc, revision } = getSitePart(ctx, part.id)
  const paths = pathMap(ctx)
  return {
    part: { part_id: part.id, kind: part.kind, key: part.key, label: part.label, state: part.workflowState, is_live: !!part.publishedVersionId, draft_revision: revision },
    document: doc,
    links: findLinks(doc, 'sitepart').map((l) => linkSummary(l, ctx, paths)),
    edit_fields: sitePartEditFields(input.kind),
  }
}

const FIELD_OMIT = ['change_id', 'reason']

/** The write-tool fields for this kind, in the same shape as list_components prop_fields. */
function sitePartEditFields(kind: In<typeof S.getSitePartInput>['kind']) {
  if (kind === 'footer') return { tool: 'set_footer', fields: propFields(S.setFooterInput, undefined, FIELD_OMIT) }
  if (kind === 'header') return { tool: 'set_header', fields: propFields(S.setHeaderInput, undefined, FIELD_OMIT) }
  if (kind === 'banner') return { tool: 'set_banner', fields: propFields(S.setBannerInput, undefined, FIELD_OMIT) }
  const seen = new Set<string>()
  const fields = [S.addMenuItemInput, S.renameMenuItemInput, S.setMenuItemTileInput].flatMap((schema) => propFields(schema, undefined, FIELD_OMIT)).filter((field) => {
    if (seen.has(field.path)) return false
    seen.add(field.path)
    return true
  })
  return { tool: 'add_menu_item', fields }
}

export function listComponents(ctx: ServiceCtx, input: { detail?: 'summary' | 'full'; types?: string[] } = {}) {
  const guides = new Map(listBlockAiSummaries().map((g) => [g.type, g]))
  const all = ctx.registry.list()
  let defs = all
  if (input.types?.length) {
    const unknown = input.types.filter((type) => !ctx.registry.has(type))
    if (unknown.length) throw new AppError('validation_failed', `Not section types: ${unknown.join(', ')}. Call list_components with detail "summary" for the list.`, [{ path: 'types', message: 'Unknown section type.' }])
    const wanted = new Set(input.types)
    defs = all.filter((def) => wanted.has(def.type))
  }
  const siteCss = readComponentCss(ctx)
  const siteDefaults = readComponentDefaults(ctx)
  const site = (type: string) => ({ ...(siteCss[type] ? { site_css: siteCss[type] } : {}), ...(siteDefaults[type] ? { site_defaults: siteDefaults[type] } : {}) })
  // The Add-panel heading, only when it is not the category. Omitted otherwise so the summary stays small.
  const heading = (def: { group?: string }) => (def.group ? { group: def.group } : {})
  if (input.detail === 'summary') {
    return {
      components: defs.map((def) => {
        const g = guides.get(def.type)
        const schema = ctx.registry.jsonSchema(def.type) as { properties?: Record<string, unknown>; required?: string[] }
        const required = new Set(schema.required ?? [])
        return {
          type: def.type,
          label: def.label,
          category: def.category,
          ...heading(def),
          purpose: g?.purpose ?? (def.plugin?.describe || null),
          ...(def.plugin ? { trust: def.plugin.trust === 'official' ? 'Official' : 'Self-installed' } : {}),
          fields: Object.keys(schema.properties ?? {}).map((name) => (required.has(name) ? `${name}*` : name)),
          ...site(def.type),
        }
      }),
      note: 'Summary only. Fields marked * are required. `group`, when present, is the Add-panel heading; otherwise the heading is `category`. Many sections have a layout field: choose layouts that suit the brand and vary them down the page instead of repeating one look. Call list_components with detail "full" and types [...] for prop_fields (each prop\'s path, type, example and meaning), the guidance and the props_schema. To restyle, use edit_brand (site), set_component_style (every section of a type) or set_block_css (one section).',
    }
  }
  return {
    components: defs.map((def) => {
      const g = guides.get(def.type)
      return {
        type: def.type,
        label: def.label,
        category: def.category,
        ...heading(def),
        ...(pluginHint(ctx, def.type) ? { plugin_author_hint: pluginHint(ctx, def.type) } : {}),
        purpose: g?.purpose ?? (def.plugin?.describe || null),
        ...(def.plugin ? { trust: def.plugin.trust === 'official' ? 'Official' : 'Self-installed' } : {}),
        use_when: g?.useWhen ?? null,
        avoid_when: g?.avoidWhen ?? null,
        pairs_with: g?.pairsWith ?? [],
        fields_guidance: g?.fields ?? null,
        good_example_props: g?.good.props ?? def.sample,
        prop_fields: blockPropFields(def),
        props_schema: ctx.registry.jsonSchema(def.type),
        ...site(def.type),
      }
    }),
  }
}

export function listPageTypes(ctx: ServiceCtx) {
  return {
    page_types: listTemplates(ctx)
      .filter((t) => t.live)
      .map((t) => {
        const rules = getTemplateRules(ctx, t.key)
        const required = rules?.requiredBlocks ?? []
        return {
          key: t.key,
          label: t.label,
          allowed_section_types: rules?.allowedBlocks ?? [],
          required_section_types: required,
          starting_sections: rules?.startingBlocks.map((b) => b.type) ?? [],
        }
      }),
    note: 'Required section types are checked when a change is published, not while you are drafting.',
  }
}

interface SearchHit {
  target: { type: 'page' | 'site_part'; id: string; label: string; path: string | null }
  where: string
  block_id: string | null
  block_type: string | null
  parent_id?: string
  column?: number
  snippet: string
  in_live: boolean
}

export function searchContent(ctx: ServiceCtx, input: In<typeof S.searchContentInput>) {
  const hits: SearchHit[] = []
  const add = (h: SearchHit) => hits.push(h)
  for (const p of allPages(ctx)) {
    const draft = readDoc(ctx, p.draftVersionId!)
    const live = p.publishedVersionId ? readDoc(ctx, p.publishedVersionId) : null
    const liveWhere = new Set(live ? textHitsInBlocks(live.blocks, input.query).map((hit) => hit.where) : [])
    for (const hit of textHitsInBlocks(draft.blocks, input.query)) {
      add({
        target: { type: 'page', id: p.id, label: p.title, path: p.path },
        where: hit.where,
        block_id: hit.blockId,
        block_type: hit.blockType,
        ...(hit.parentId !== undefined ? { parent_id: hit.parentId, column: hit.column } : {}),
        snippet: hit.snippet,
        in_live: liveWhere.has(hit.where),
      })
    }
    const titleHit = searchText({ title: draft.title }, input.query)[0]
    if (titleHit) add({ target: { type: 'page', id: p.id, label: p.title, path: p.path }, where: 'title', block_id: null, block_type: null, snippet: titleHit.snippet, in_live: live?.title === draft.title })
    const descHit = draft.seo.description ? searchText({ description: draft.seo.description }, input.query)[0] : null
    if (descHit) add({ target: { type: 'page', id: p.id, label: p.title, path: p.path }, where: 'seo.description', block_id: null, block_type: null, snippet: descHit.snippet, in_live: live?.seo.description === draft.seo.description })
  }
  for (const part of allParts(ctx)) {
    const draft = readSitePartDoc(ctx, part)
    const live = part.publishedVersionId ? readSitePartDoc(ctx, part, part.publishedVersionId) : null
    for (const h of searchText(draft, input.query)) {
      add({ target: { type: 'site_part', id: part.id, label: part.label, path: null }, where: pathString(h.path), block_id: null, block_type: null, snippet: h.snippet, in_live: !!live && searchText(live, input.query).some((x) => pathString(x.path) === pathString(h.path)) })
    }
  }
  return { query: input.query, total: hits.length, truncated: hits.length > input.limit, results: hits.slice(0, input.limit), note: 'Searched the draft of every page and site part (what edits will change). in_live says whether the live site has it too.' }
}

interface LinkResult {
  target: { type: 'page' | 'site_part'; id: string; label: string; path: string | null }
  block_id: string | null
  block_type: string | null
  parent_id?: string
  column?: number
  link: ReturnType<typeof linkSummary>
  in_live: boolean
}

function matchingLinks(ctx: ServiceCtx, url: string, match: 'exact' | 'prefix' | 'domain') {
  const org = origin(ctx)
  const paths = pathMap(ctx)
  const matches = (h: LinkHit) => hrefMatches(h.pageId ? (paths.get(h.pageId) ?? '') : h.href, url, match, org)
  return { matches, paths }
}

export function findLinksFor(ctx: ServiceCtx, input: In<typeof S.findLinksInput>) {
  const { matches, paths } = matchingLinks(ctx, input.url, input.match)
  const results: LinkResult[] = []
  for (const p of allPages(ctx)) {
    const draft = readDoc(ctx, p.draftVersionId!)
    const live = p.publishedVersionId ? readDoc(ctx, p.publishedVersionId) : null
    const keyOf = (blockId: string, link: LinkHit) => `${blockId}|${pathString(link.path)}|${link.href}`
    const liveKeys = new Set(live ? linksInBlocks(live.blocks).filter((row) => matches(row.link)).map((row) => keyOf(row.block.id, row.link)) : [])
    for (const row of linksInBlocks(draft.blocks).filter((item) => matches(item.link))) {
      results.push({
        target: { type: 'page', id: p.id, label: p.title, path: p.path },
        block_id: row.block.id,
        block_type: row.block.type,
        ...(row.parentId !== undefined ? { parent_id: row.parentId, column: row.column } : {}),
        link: linkSummary(row.link, ctx, paths),
        in_live: liveKeys.has(keyOf(row.block.id, row.link)),
      })
    }
  }
  for (const part of allParts(ctx)) {
    const draft = readSitePartDoc(ctx, part)
    const live = part.publishedVersionId ? readSitePartDoc(ctx, part, part.publishedVersionId) : null
    const liveKeys = new Set(live ? findLinks(live, 'sitepart').filter(matches).map((l) => `${pathString(l.path)}|${l.href}`) : [])
    for (const l of findLinks(draft, 'sitepart').filter(matches)) {
      results.push({ target: { type: 'site_part', id: part.id, label: part.label, path: null }, block_id: null, block_type: null, link: linkSummary(l, ctx, paths), in_live: liveKeys.has(`${pathString(l.path)}|${l.href}`) })
    }
  }
  const not = results.filter((r) => !r.link.removable).length
  return {
    url: input.url,
    match: input.match,
    total: results.length,
    truncated: results.length > input.limit,
    pages_affected: new Set(results.filter((r) => r.target.type === 'page').map((r) => r.target.id)).size,
    site_parts_affected: [...new Set(results.filter((r) => r.target.type === 'site_part').map((r) => r.target.label))],
    cannot_be_removed_on_their_own: not,
    results: results.slice(0, input.limit),
    note: 'Searched the draft of every page and site part. Pass total as expected_matches to remove_link. in_live says whether the live site has the link too.',
  }
}

export function listChangesFor(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.listChangesInput>) {
  return {
    changes: listChanges(ctx, agent, { status: input.status, limit: input.limit }).map((r) => ({ change_id: r.id, title: r.title, status: r.status, reason: r.reason, created_at: r.createdAt, published_at: r.publishedAt, targets: changeTargets(r).map((t) => ({ type: t.type, label: t.label, path: t.path ?? null })) })),
  }
}

export function getChangeFor(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.getChangeInput>) {
  return changeView(ctx, agent, requireOwnChange(ctx, agent, input.change_id))
}

// ---------------------------------------------------------------------------------------------------------------------
// Edits: text, links

interface Candidate {
  id: string
  label: string
  path: string | null
  blocked: string | null
}

function blockedReason(state: string, label: string): string | null {
  if (state === 'in_review') return `${label} is waiting for approval`
  if (state === 'approved') return `${label} is being published`
  return null
}

function candidates(ctx: ServiceCtx, input: { page_id?: string; path?: string; everywhere?: boolean }): { pages: (typeof pages.$inferSelect & { blocked: string | null })[]; parts: (typeof siteParts.$inferSelect & { blocked: string | null })[] } {
  if (!input.everywhere) {
    const p = resolvePage(ctx, input)
    return { pages: [{ ...p, blocked: blockedReason(p.workflowState, `"${p.title}"`) }], parts: [] }
  }
  return {
    pages: allPages(ctx).map((p) => ({ ...p, blocked: blockedReason(p.workflowState, `"${p.title}"`) })),
    parts: allParts(ctx).map((p) => ({ ...p, blocked: blockedReason(p.workflowState, `the ${p.label.toLowerCase()}`) })),
  }
}

function assertNotBlocked(items: { blocked: string | null }[], skip: boolean | undefined): string[] {
  const blocked = items.filter((i) => i.blocked).map((i) => i.blocked!)
  if (blocked.length && !skip) {
    throw new AppError('invalid_state', `Cannot edit while ${blocked.join('; ')}. Wait for those to finish, or pass skip_blocked: true to leave them out (they will be listed in "skipped").`, undefined, { blocked })
  }
  return blocked
}

function checkExpected(found: number, expected: number | undefined, detail: unknown) {
  if (expected !== undefined && found !== expected) {
    throw new AppError('match_count_mismatch', `You expected ${expected} match${expected === 1 ? '' : 'es'} but there are ${found}. Nothing was changed. Look at "found", tell the person if it surprises you, then call again with expected_matches ${found} if that is right.`, undefined, { found: detail, actual: found })
  }
}

export function editText(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.editTextInput>) {
  const c = candidates(ctx, input)
  const skipped = assertNotBlocked([...c.pages, ...c.parts], input.skip_blocked)
  const opts = { caseSensitive: input.case_sensitive, wholeWord: input.whole_word }

  interface PagePlan { page: typeof pages.$inferSelect; ops: InternalOp[]; count: number; samples: { where: string; before: string; after: string }[] }
  const pagePlans: PagePlan[] = []
  const partPlans: { part: typeof siteParts.$inferSelect; doc: SitePartDoc; count: number; samples: { where: string; before: string; after: string }[] }[] = []
  let found = 0

  for (const p of c.pages.filter((x) => !x.blocked)) {
    const doc = readDoc(ctx, p.draftVersionId!)
    const edited = textEditsInBlocks(doc.blocks, input.find, input.replace, opts)
    found += edited.count
    if (edited.count) pagePlans.push({ page: p, ops: edited.ops, count: edited.count, samples: edited.samples })
  }
  for (const part of c.parts.filter((x) => !x.blocked)) {
    const doc = readSitePartDoc(ctx, part)
    const r = replaceText(doc, input.find, input.replace, opts)
    const matches = r.replacements.reduce((s, x) => s + x.count, 0)
    if (!matches) continue
    found += matches
    const valid = validateSitePartDoc(part.kind, r.value)
    if (!valid.ok) throw new AppError('validation_failed', `The new text does not fit in the ${part.label.toLowerCase()}: ${valid.issues[0]!.message}`, valid.issues)
    partPlans.push({ part, doc: valid.doc, count: matches, samples: r.replacements.slice(0, 3).map((x) => ({ where: pathString(x.path), before: x.before, after: x.after })) })
  }
  const detail = [...pagePlans.map((p) => ({ page: p.page.title, path: p.page.path, matches: p.count })), ...partPlans.map((p) => ({ site_part: p.part.label, matches: p.count }))]
  if (found === 0) throw new AppError('no_matches', `"${input.find}" was not found in ${input.everywhere ? 'the draft of any page or site part' : `"${c.pages[0]!.title}"`}. Use search_content to see how the text is actually written. Text split by bold or a link must be edited run by run, or use insert_rich_text or edit_component.`)
  checkExpected(found, input.expected_matches, detail)
  const replaceable = pagePlans.reduce((s, p) => s + p.count, 0) + partPlans.reduce((s, p) => s + p.count, 0)

  const done = runInChange(ctx, agent, { changeId: input.change_id, title: `Change text: "${input.find.slice(0, 40)}" to "${input.replace.slice(0, 40)}"`, reason: input.reason }, (h) => {
    for (const p of pagePlans) h.editPage(p.page.id, 'edit_text', p.ops)
    for (const p of partPlans) h.editPart(p.part.id, 'edit_text', p.doc)
  })
  return {
    ...editView(ctx, agent, done.change),
    result: {
      replaced: replaceable,
      pages: pagePlans.map((p) => ({ page_id: p.page.id, title: p.page.title, path: p.page.path, replacements: p.count, examples: p.samples })),
      site_parts: partPlans.map((p) => ({ part_id: p.part.id, label: p.part.label, replacements: p.count, examples: p.samples })),
      skipped,
    },
  }
}

function linkPlan(ctx: ServiceCtx, input: { url: string; match: 'exact' | 'prefix' | 'domain'; page_id?: string; path?: string; everywhere?: boolean; skip_blocked?: boolean; expected_matches?: number }) {
  const c = candidates(ctx, input)
  const skipped = assertNotBlocked([...c.pages, ...c.parts], input.skip_blocked)
  const { matches } = matchingLinks(ctx, input.url, input.match)
  const pagePlans = c.pages
    .filter((p) => !p.blocked)
    .map((p) => {
      const doc = readDoc(ctx, p.draftVersionId!)
      const hitCount = countOwnLinks(doc.blocks, matches)
      return { page: p, doc, hitCount }
    })
    .filter((x) => x.hitCount)
  const partPlans = c.parts
    .filter((p) => !p.blocked)
    .map((p) => {
      const doc = readSitePartDoc(ctx, p)
      return { part: p, doc, hits: findLinks(doc, 'sitepart').filter(matches) }
    })
    .filter((x) => x.hits.length)
  const found = pagePlans.reduce((s, p) => s + p.hitCount, 0) + partPlans.reduce((s, p) => s + p.hits.length, 0)
  const detail = [...pagePlans.map((p) => ({ page: p.page.title, path: p.page.path, links: p.hitCount })), ...partPlans.map((p) => ({ site_part: p.part.label, links: p.hits.length }))]
  if (found === 0) throw new AppError('no_matches', `No link to "${input.url}" (match: ${input.match}) was found in ${input.everywhere ? 'the draft of any page or site part' : `"${c.pages[0]!.title}"`}. Use find_links to see the links that exist, and check the match mode.`)
  checkExpected(found, input.expected_matches, detail)
  return { pagePlans, partPlans, skipped, found, matches }
}

function linkWhere(title: string, blockId: string, path: Path): string {
  return `${title}: ${blockId}.${pathString(path)}`
}

export function removeLink(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.removeLinkInput>) {
  const plan = linkPlan(ctx, input)
  const couldNot: { where: string; label: string | null; href: string; why: string }[] = []
  let removedCount = 0
  const pageOps = plan.pagePlans.map((pp) => {
    const edited = removeLinkOps(pp.doc.blocks, ctx.registry, plan.matches)
    for (const item of edited.unremovable) couldNot.push({ where: linkWhere(pp.page.title, item.blockId, item.path), label: item.label, href: item.href, why: item.reason })
    for (const item of edited.rejected) couldNot.push({ where: linkWhere(pp.page.title, item.blockId, item.path), label: item.label, href: item.href, why: `The "${item.blockType}" section needs this link to be valid (${item.reason}). Remove the section with remove_component, or point the link elsewhere with replace_link.` })
    removedCount += edited.removed
    return { pp, ops: edited.ops }
  })
  const partDocs = plan.partPlans.map((pp) => {
    const r = removeLinks(pp.doc, pp.hits)
    for (const u of r.unremovable) couldNot.push({ where: `${pp.part.label}: ${pathString(u.path)}`, label: u.label, href: u.href, why: u.reason })
    const valid = validateSitePartDoc(pp.part.kind, r.value)
    if (!valid.ok) {
      for (const x of r.removed) couldNot.push({ where: `${pp.part.label}: ${pathString(x.path)}`, label: x.label, href: x.href, why: `The ${pp.part.label.toLowerCase()} would not be valid without it (${valid.issues[0]!.message}).` })
      return { pp, doc: null as SitePartDoc | null }
    }
    removedCount += r.removed.length
    return { pp, doc: r.value as SitePartDoc }
  })
  if (couldNot.length && !input.skip_unremovable) {
    throw new AppError('validation_failed', `${couldNot.length} link${couldNot.length === 1 ? '' : 's'} cannot be removed on their own, so nothing was changed. See "could_not_remove". Either fix those by hand (remove_component, remove_menu_item, replace_link), or call again with skip_unremovable: true to remove the rest and report these.`, couldNot.map((c) => ({ path: c.where, message: c.why })), { could_not_remove: couldNot })
  }
  if (removedCount === 0) throw new AppError('no_matches', 'None of the matching links could be removed.', undefined, { could_not_remove: couldNot })

  const done = runInChange(ctx, agent, { changeId: input.change_id, title: `Remove link to ${input.url.slice(0, 80)}`, reason: input.reason }, (h) => {
    for (const x of pageOps) if (x.ops.length) h.editPage(x.pp.page.id, 'remove_link', x.ops)
    for (const x of partDocs) if (x.doc) h.editPart(x.pp.part.id, 'remove_link', x.doc)
  })
  return {
    ...editView(ctx, agent, done.change),
    result: {
      links_removed: removedCount,
      complete: couldNot.length === 0,
      could_not_remove: couldNot,
      pages: plan.pagePlans.map((p) => ({ page_id: p.page.id, title: p.page.title, path: p.page.path, links: p.hitCount })),
      site_parts: plan.partPlans.map((p) => ({ part_id: p.part.id, label: p.part.label, links: p.hits.length })),
      skipped: plan.skipped,
    },
  }
}

export function replaceLink(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.replaceLinkInput>) {
  if (!isSafeHref(input.new_url)) throw new AppError('validation_failed', 'new_url must start with https://, http://, mailto:, tel:, / or #.', [{ path: 'new_url', message: 'Not a safe link.' }])
  const plan = linkPlan(ctx, input)
  const pageOps = plan.pagePlans.map((pp) => {
    const edited = replaceLinkOps(pp.doc.blocks, plan.matches, input.new_url)
    return { pp, ops: edited.ops, changed: edited.changed }
  })
  const partDocs = plan.partPlans.map((pp) => {
    const r = replaceLinks(pp.doc, pp.hits, input.new_url)
    const valid = validateSitePartDoc(pp.part.kind, r.value)
    if (!valid.ok) throw new AppError('validation_failed', `The new link does not fit in the ${pp.part.label.toLowerCase()}: ${valid.issues[0]!.message}`, valid.issues)
    return { pp, doc: valid.doc, changed: r.changed.length }
  })
  const done = runInChange(ctx, agent, { changeId: input.change_id, title: `Change link ${input.url.slice(0, 50)} to ${input.new_url.slice(0, 50)}`, reason: input.reason }, (h) => {
    for (const x of pageOps) h.editPage(x.pp.page.id, 'add_link', x.ops)
    for (const x of partDocs) h.editPart(x.pp.part.id, 'add_link', x.doc)
  })
  return {
    ...editView(ctx, agent, done.change),
    result: {
      links_changed: pageOps.reduce((s, x) => s + x.changed, 0) + partDocs.reduce((s, x) => s + x.changed, 0),
      new_url: input.new_url,
      pages: plan.pagePlans.map((p) => ({ page_id: p.page.id, title: p.page.title, path: p.page.path, links: p.hitCount })),
      site_parts: plan.partPlans.map((p) => ({ part_id: p.part.id, label: p.part.label, links: p.hits.length })),
      skipped: plan.skipped,
    },
  }
}

export function insertRichTextInto(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.insertRichTextInput>) {
  const page = resolvePage(ctx, input)
  const doc = readDoc(ctx, page.draftVersionId!)
  const block = findBlock(doc, input.block_id)?.block
  if (!block) throw new AppError('not_found', `The page "${page.title}" has no section ${input.block_id}. Use get_page to see the section ids.`)
  const current = block.props[input.prop]
  if (!isRichTextValue(current)) throw new AppError('validation_failed', `The "${input.prop}" prop of this ${block.type} section is not rich text. get_page lists rich-text props under rich_text. For other props use edit_component.`, [{ path: 'prop', message: 'Not a rich-text prop.' }])
  const md = markdownToRichText(input.markdown)
  if (!md.ok) throw new AppError('validation_failed', md.message, [{ path: 'markdown', message: md.message }])
  const position = typeof input.position === 'string' ? input.position : { afterText: input.position.after_text }
  const next = insertRichText(current, md.doc, position)
  if (!next) throw new AppError('no_matches', `No paragraph, heading or list contains "${typeof input.position === 'object' ? input.position.after_text : ''}", so nothing was added. Use get_page to see the text, or use position "end".`)
  const done = runInChange(ctx, agent, { changeId: input.change_id, title: `Add text to ${page.title}`, reason: input.reason }, (h) => {
    h.editPage(page.id, 'edit_text', [{ op: 'update_props', blockId: block.id, props: { [input.prop]: next } }])
  })
  return { ...editView(ctx, agent, done.change), result: { added_to: { page_id: page.id, block_id: block.id, prop: input.prop }, now_reads: richTextToMarkdown(next) } }
}

// ---------------------------------------------------------------------------------------------------------------------
// Edits: sections and page details

function pageOf(ctx: ServiceCtx, input: { page_id?: string; path?: string }) {
  return resolvePage(ctx, input)
}

function requireBlock(ctx: ServiceCtx, pageId: string, blockId: string) {
  const page = requirePage(ctx, pageId)
  const doc = readDoc(ctx, page.draftVersionId!)
  const block = findBlock(doc, blockId)?.block
  if (!block) throw new AppError('not_found', `The page "${page.title}" has no section ${blockId}. Use get_page to see the section ids.`)
  return { page, doc, block }
}

export function editComponent(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.editComponentInput>) {
  const page = pageOf(ctx, input)
  const { block } = requireBlock(ctx, page.id, input.block_id)
  const asked = Object.keys(input.props).length + Object.keys(input.set ?? {}).length + (input.unset?.length ?? 0)
  if (!asked) throw new AppError('validation_failed', 'Give props to set or unset.', [{ path: 'props', message: 'Nothing to change.' }])
  const next = applyPropPatch(block.props, input, ctx.registry.get(block.type)?.props)
  const update = topLevelPropUpdate(block.props, next)
  if (!Object.keys(update.props).length && !update.unset.length) throw new AppError('validation_failed', 'That does not change the section.', [{ path: 'set', message: 'Nothing to change.' }])
  const done = runInChange(ctx, agent, { changeId: input.change_id, title: `Edit ${block.type} on ${page.title}`, reason: input.reason }, (h) => {
    h.editPage(page.id, 'edit_sections', [{ op: 'update_props', blockId: block.id, props: update.props, ...(update.unset.length ? { unset: update.unset } : {}) }])
  })
  return { ...editView(ctx, agent, done.change), result: { page_id: page.id, block_id: block.id } }
}

export function setBlockCss(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.setBlockCssInput>) {
  const page = pageOf(ctx, input)
  const { block } = requireBlock(ctx, page.id, input.block_id)
  const done = runInChange(ctx, agent, { changeId: input.change_id, title: `Custom CSS on ${block.type} on ${page.title}`, reason: input.reason }, (h) => {
    return h.editPage(page.id, 'edit_css', [{ op: 'set_block_css', blockId: block.id, css: input.css }])
  })
  const stored = findBlock(done.result.doc, block.id)?.block.css
  return { ...editView(ctx, agent, done.change), result: { page_id: page.id, block_id: block.id, custom_css: !!stored } }
}

export function addComponent(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.addComponentInput>) {
  const page = pageOf(ctx, input)
  if (!ctx.registry.has(input.type)) throw new AppError('validation_failed', `"${input.type}" is not a section type. Use list_components for the types.`, [{ path: 'type', message: 'Unknown section type.' }])
  const done = runInChange(ctx, agent, { changeId: input.change_id, title: `Add ${input.type} to ${page.title}`, reason: input.reason }, (h) => {
    return h.editPage(page.id, 'edit_sections', [{ op: 'add_block', block: { type: input.type, props: withComponentDefaults(ctx, input.type, input.props) }, ...(input.after_block_id ? { afterBlockId: input.after_block_id } : {}), ...(input.index !== undefined ? { index: input.index } : {}), ...(input.column !== undefined ? { column: input.column } : {}), ...(input.parent_id ? { parentId: input.parent_id } : {}) }])
  })
  return { ...editView(ctx, agent, done.change), result: { page_id: page.id, sections_now: sectionsNow(done.result.doc.blocks) } }
}

export function removeComponent(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.removeComponentInput>) {
  const page = pageOf(ctx, input)
  const { block } = requireBlock(ctx, page.id, input.block_id)
  const done = runInChange(ctx, agent, { changeId: input.change_id, title: `Remove ${block.type} from ${page.title}`, reason: input.reason }, (h) => h.editPage(page.id, 'edit_sections', [{ op: 'remove_block', blockId: block.id }]))
  return { ...editView(ctx, agent, done.change), result: { page_id: page.id, removed_block_id: block.id, sections_now: sectionsNow(done.result.doc.blocks) } }
}

export function moveComponent(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.moveComponentInput>) {
  const page = pageOf(ctx, input)
  const { block } = requireBlock(ctx, page.id, input.block_id)
  const done = runInChange(ctx, agent, { changeId: input.change_id, title: `Move ${block.type} on ${page.title}`, reason: input.reason }, (h) => h.editPage(page.id, 'edit_sections', [{ op: 'move_block', blockId: block.id, toIndex: input.to_index, ...(input.column !== undefined ? { column: input.column } : {}), ...(input.parent_id ? { parentId: input.parent_id } : {}) }]))
  return { ...editView(ctx, agent, done.change), result: { page_id: page.id, sections_now: sectionsNow(done.result.doc.blocks) } }
}

/** The draft ops for set_page_details. Chat and MCP both call this, then applyPageOps. */
export function pageDetailOps(
  ctx: ServiceCtx,
  input: {
    title?: string
    slug?: string
    parentId?: string | null
    seoTitle?: string | null
    seoDescription?: string | null
    noindex?: boolean
    hideFromSearch?: boolean
    image?: string | null
    canonical?: string | null
    date?: string | null
    tags?: string[]
    hideFromLists?: boolean
  },
): Op[] {
  if (typeof input.image === 'string') {
    try {
      getMedia(ctx, input.image)
    } catch (error) {
      if (error instanceof AppError && error.code === 'not_found') {
        throw new AppError('validation_failed', "The social image must already be in this site's library. Use list_media.", [{ path: 'image', message: "Not in this site's library." }])
      }
      throw error
    }
  }
  const ops: Op[] = []
  if (input.title !== undefined || input.slug !== undefined || input.parentId !== undefined) {
    ops.push({
      op: 'set_meta',
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
      ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
    })
  }
  if (input.seoTitle !== undefined || input.seoDescription !== undefined || input.noindex !== undefined || input.hideFromSearch !== undefined || input.image !== undefined || input.canonical !== undefined) {
    ops.push({
      op: 'set_seo',
      ...(input.seoTitle !== undefined ? { title: input.seoTitle } : {}),
      ...(input.seoDescription !== undefined ? { description: input.seoDescription } : {}),
      ...(input.noindex !== undefined ? { noindex: input.noindex } : {}),
      ...(input.hideFromSearch !== undefined ? { hideFromSearch: input.hideFromSearch } : {}),
      ...(input.image !== undefined ? { image: input.image } : {}),
      ...(input.canonical !== undefined ? { canonical: input.canonical } : {}),
    })
  }
  if (input.date !== undefined || input.tags !== undefined || input.hideFromLists !== undefined) {
    ops.push({
      op: 'set_listing',
      ...(input.date !== undefined ? { date: input.date } : {}),
      ...(input.tags !== undefined ? { tags: input.tags } : {}),
      ...(input.hideFromLists !== undefined ? { hideFromLists: input.hideFromLists } : {}),
    })
  }
  if (!ops.length) throw new AppError('validation_failed', 'Give at least one thing to change.')
  return ops
}

export function setPageDetails(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.setPageDetailsInput>) {
  const page = resolvePage(ctx, { page_id: input.pageId, path: input.path })
  const ops = pageDetailOps(ctx, input)
  const done = runInChange(ctx, agent, { changeId: input.changeId, title: `Change details of ${page.title}`, reason: input.reason }, (h) => h.editPage(page.id, 'edit_page_details', ops))
  return { ...editView(ctx, agent, done.change), result: { page_id: page.id, title: done.result.doc.title, path: done.result.meta.path, seo: done.result.doc.seo, listing: done.result.doc.listing } }
}

export function createPageFor(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.createPageInput>) {
  for (const s of input.sections) {
      }
  const parent = input.parent_path ? resolvePage(ctx, { path: input.parent_path }) : null
  const done = runInChange(ctx, agent, { changeId: input.change_id, title: `Create page: ${input.title}`, reason: input.reason }, (h) => {
    const { page } = createPage(ctx, h.actor, { title: input.title, template: input.page_type, slug: input.slug, parentId: parent?.id ?? null })
    h.addCreatedPage({ id: page.id, title: page.title, path: page.path, draftRevision: page.draftRevision, template: page.template }, 'create_page')
    if (input.sections.length) h.editPage(page.id, 'create_page', input.sections.map((s) => ({ op: 'add_block' as const, block: { type: s.type, props: withComponentDefaults(ctx, s.type, s.props) } })))
    return page.id
  })
  const page = requirePage(ctx, done.result)
  return { ...editView(ctx, agent, done.change), result: { page_id: page.id, path: page.path, page_type: page.template, note: 'The page exists as a draft only. It is not live until the change is published.' } }
}

/** Say which page in a create_pages call a validation error belongs to, with paths an agent can map to its input. */
function inPage<T>(index: number, title: string, blockOffset: number, fn: () => T): T {
  try {
    return fn()
  } catch (e) {
    if (!(e instanceof AppError) || e.code !== 'validation_failed') throw e
    const at = `pages.${index}`
    const fields = (e.fields ?? []).map((f) => ({ ...f, path: `${at}.${f.path.replace(/^blocks\.(\d+)/, (_m, n: string) => `sections.${Number(n) - blockOffset}`)}` }))
    const where = fields[0]?.path ? ` (${fields[0].path})` : ''
    throw new AppError('validation_failed', `Page ${index + 1} ("${title}")${where}: ${e.message} Nothing was created.`, fields)
  }
}

/** Build several pages in one change (phase 5). All or nothing: one bad page, section or menu item and nothing is created. */
export function createPagesFor(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.createPagesInput>) {
  if (agent.token.access !== 'draft') throw new AppError('forbidden', 'This token is read-only. Ask the site owner for a token that can make drafts.')
  const done = stagePages(ctx, authorOf(agent), input)
  return { ...editView(ctx, agent, done.change), result: done.result }
}

/** The same page build, for a builder session as well as a token. The caller supplies the reason. */
export function stagePages(ctx: ServiceCtx, author: ChangeAuthor, input: In<typeof S.createPagesInput>) {
  const refs = new Set<string>()
  input.pages.forEach((p, i) => {
    const at = `pages.${i}`
    if (p.parent_path && p.parent_ref) throw new AppError('validation_failed', `Page ${i + 1} ("${p.title}") has both parent_path and parent_ref. Give one.`, [{ path: `${at}.parent_ref`, message: 'Give parent_path or parent_ref, not both.' }])
    if (p.parent_ref && !refs.has(p.parent_ref)) throw new AppError('validation_failed', `Page ${i + 1} ("${p.title}") says parent_ref "${p.parent_ref}", but no EARLIER page in this call has that ref. Parents must come first in the list.`, [{ path: `${at}.parent_ref`, message: 'No earlier page has this ref.' }])
    if (p.ref) {
      if (refs.has(p.ref)) throw new AppError('validation_failed', `Two pages share the ref "${p.ref}".`, [{ path: `${at}.ref`, message: 'Refs must be different.' }])
      refs.add(p.ref)
    }
    for (const sec of p.sections) {
            }
  })
  const done = runInChangeAs(ctx, author, { changeId: input.change_id, title: input.pages.length === 1 ? `Create page: ${input.pages[0]!.title}` : `Build ${input.pages.length} pages: ${input.pages.map((p) => p.title).join(', ').slice(0, 80)}`, reason: input.reason }, (h) => {
    const byRef = new Map<string, string>()
    const made: { ref: string | null; page_id: string; path: string; title: string; page_type: string; menu?: { menu_key: string; label: string; under_label?: string } }[] = []
    for (const [i, p] of input.pages.entries()) {
      const parent = p.parent_ref ? requirePage(ctx, byRef.get(p.parent_ref)!) : p.parent_path ? resolvePage(ctx, { path: p.parent_path }) : null
      const { page } = inPage(i, p.title, 0, () => createPage(ctx, h.actor, { title: p.title, template: p.page_type, slug: p.slug, parentId: parent?.id ?? null }))
      h.addCreatedPage({ id: page.id, title: page.title, path: page.path, draftRevision: page.draftRevision, template: page.template }, 'create_page')
      const offset = p.sections.length ? readDoc(ctx, requirePage(ctx, page.id).draftVersionId!).blocks.length : 0
      if (p.sections.length) inPage(i, p.title, offset, () => h.editPage(page.id, 'create_page', p.sections.map((sec) => ({ op: 'add_block' as const, block: { type: sec.type, props: withComponentDefaults(ctx, sec.type, sec.props) } }))))
      if (p.ref) byRef.set(p.ref, page.id)
      const row = requirePage(ctx, page.id)
      made.push({ ref: p.ref ?? null, page_id: page.id, path: row.path, title: page.title, page_type: page.template, ...(p.menu ? { menu: { menu_key: p.menu.menu_key, label: p.menu.label ?? p.title.slice(0, 80), under_label: p.menu.under_label } } : {}) })
    }
    const menuKeys = [...new Set(made.flatMap((m) => (m.menu ? [m.menu.menu_key] : [])))]
    const menus: string[] = []
    for (const key of menuKeys) {
      const part = findPart(ctx, 'menu', key)
      const menu = structuredClone(readSitePartDoc(ctx, part)) as MenuDoc
      for (const m of made.filter((x) => x.menu?.menu_key === key)) {
        const item = { id: newItemId(), label: m.menu!.label, target: { type: 'page' as const, pageId: m.page_id } }
        if (m.menu!.under_label) {
          const parent = menu.items.find((i) => i.label.toLowerCase() === m.menu!.under_label!.toLowerCase())
          if (!parent) throw new AppError('not_found', `No top-level item "${m.menu!.under_label}" in the "${key}" menu. Use get_site_part with kind "menu" to see the items.`)
          parent.children.push(item)
        } else menu.items.push({ ...item, children: [] })
      }
      const valid = validateSitePartDoc('menu', menu)
      if (!valid.ok) throw new AppError('validation_failed', `The menu "${key}" would become invalid: ${valid.issues[0]!.message}`, valid.issues)
      h.editPart(part.id, 'edit_menu', valid.doc)
      menus.push(key)
    }
    return { made, menus }
  })
  return {
    change: done.change,
    result: {
      pages_created: done.result.made.map((m) => ({ ref: m.ref, page_id: m.page_id, path: m.path, title: m.title, page_type: m.page_type, added_to_menu: m.menu ? m.menu.menu_key : null })),
      menus_edited: done.result.menus,
      note: 'The pages exist as drafts only. Nothing is live until the change is published. If you build several pages, show the person a preview and check with them before publishing (a suggestion, not enforced).',
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Edits: menus and banner

function newItemId() {
  return newId('block')
}

type MenuItem = MenuDoc['items'][number]
type MenuChild = MenuItem['children'][number]

function locateItem(menu: MenuDoc, ref: { item_id?: string; label?: string }): { item: MenuItem | MenuChild; parent: MenuItem | null; index: number } {
  const found: { item: MenuItem | MenuChild; parent: MenuItem | null; index: number }[] = []
  menu.items.forEach((it, i) => {
    if ((ref.item_id && it.id === ref.item_id) || (!ref.item_id && ref.label && it.label.toLowerCase() === ref.label.toLowerCase())) found.push({ item: it, parent: null, index: i })
    it.children.forEach((c, j) => {
      if ((ref.item_id && c.id === ref.item_id) || (!ref.item_id && ref.label && c.label.toLowerCase() === ref.label.toLowerCase())) found.push({ item: c, parent: it, index: j })
    })
  })
  if (!found.length) throw new AppError('not_found', `No menu item matches ${ref.item_id ? `id ${ref.item_id}` : `"${ref.label}"`}. Use get_site_part with kind "menu" to see the items.`)
  if (found.length > 1) throw new AppError('validation_failed', `"${ref.label}" matches ${found.length} menu items. Use item_id instead. Candidates: ${found.map((f) => `${f.item.id} ("${f.item.label}"${f.parent ? ` under "${f.parent.label}"` : ''})`).join(', ')}.`)
  return found[0]!
}

function menuTarget(input: { url?: string; page_id?: string }, ctx: ServiceCtx) {
  if (input.page_id) {
    requirePage(ctx, input.page_id)
    return { type: 'page' as const, pageId: input.page_id }
  }
  if (!input.url || !isSafeHref(input.url)) throw new AppError('validation_failed', 'url must start with https://, http://, mailto:, tel: or /.', [{ path: 'url', message: 'Not a safe link.' }])
  return { type: 'url' as const, url: input.url }
}

function requireExistingMenu(ctx: ServiceCtx, key: string, path: string) {
  if (!allParts(ctx).some((p) => p.kind === 'menu' && p.key === key)) {
    throw new AppError('validation_failed', `There is no menu called "${key}". Use get_site_part with kind "menu" to see the menus.`, [{ path, message: 'No menu with that key.' }])
  }
}

function editMenu(ctx: ServiceCtx, agent: SignedInAgent, base: { menu_key: string; change_id?: string; reason: string }, title: string, change: (menu: MenuDoc) => void) {
  const part = findPart(ctx, 'menu', base.menu_key)
  const menu = structuredClone(readSitePartDoc(ctx, part)) as MenuDoc
  change(menu)
  const valid = validateSitePartDoc('menu', menu)
  if (!valid.ok) throw new AppError('validation_failed', valid.issues[0]!.message, valid.issues)
  const done = runInChange(ctx, agent, { changeId: base.change_id, title, reason: base.reason }, (h) => h.editPart(part.id, 'edit_menu', valid.doc))
  return { ...editView(ctx, agent, done.change), result: { menu_now: (valid.doc as MenuDoc).items.map((i) => ({ item_id: i.id, label: i.label, ...(i.highlight ? { highlight: true } : {}), ...(i.target == null ? { target: null } : {}), children: i.children.map((c) => ({ item_id: c.id, label: c.label, ...(c.image ? { image: c.image } : {}), ...(c.featured ? { featured: true } : {}) })) })) } }
}

export function removeMenuItem(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.removeMenuItemInput>) {
  return editMenu(ctx, agent, input, 'Remove a menu item', (menu) => {
    const f = locateItem(menu, input)
    if (!f.parent && 'children' in f.item && f.item.children.length && !input.remove_children) {
      throw new AppError('validation_failed', `"${f.item.label}" has ${f.item.children.length} sub-item(s). Pass remove_children: true to remove them too, or remove the sub-items first.`, [{ path: 'remove_children', message: 'Item has sub-items.' }])
    }
    if (f.parent) f.parent.children.splice(f.index, 1)
    else menu.items.splice(f.index, 1)
  })
}

export function addMenuItem(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.addMenuItemInput>) {
  return editMenu(ctx, agent, input, `Add menu item "${input.label}"`, (menu) => {
    if (input.parent_item_id) {
      const parent = menu.items.find((i) => i.id === input.parent_item_id)
      if (!parent) throw new AppError('not_found', `No top-level menu item has id ${input.parent_item_id}. Sub-items can only go under a top-level item.`)
      parent.children.splice(input.position ?? parent.children.length, 0, { id: newItemId(), label: input.label, target: menuTarget(input, ctx) })
      return
    }
    const children = (input.children ?? []).map((child) => ({ id: newItemId(), label: child.label, target: menuTarget(child, ctx) }))
    const hasLink = !!(input.url || input.page_id)
    menu.items.splice(input.position ?? menu.items.length, 0, {
      id: newItemId(),
      label: input.label,
      target: hasLink ? menuTarget(input, ctx) : null,
      ...(input.highlight ? { highlight: true } : {}),
      children,
    })
  })
}

export function renameMenuItem(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.renameMenuItemInput>) {
  return editMenu(ctx, agent, input, `Rename menu item to "${input.new_label}"`, (menu) => {
    locateItem(menu, input).item.label = input.new_label
  })
}

/** Photo tile on a sub-item. Only the draft header's menu, and only while that header is mega. */
export function setMenuItemTile(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.setMenuItemTileInput>) {
  const header = readSitePartDoc(ctx, findPart(ctx, 'header')) as HeaderDoc
  if (header.style !== 'mega') {
    throw new AppError('validation_failed', `Photo tiles only work when the header style is mega (this header is "${header.style}") and this menu is the header menu ("${header.menuKey}"). Nothing was changed.`, [{ path: 'menu_key', message: 'Header style is not mega.' }])
  }
  if (input.menu_key !== header.menuKey) {
    throw new AppError('validation_failed', `Photo tiles only work on the header's menu ("${header.menuKey}") when the header style is mega. Nothing was changed.`, [{ path: 'menu_key', message: `The header uses the menu "${header.menuKey}".` }])
  }
  return editMenu(ctx, agent, input, 'Set a menu photo tile', (menu) => {
    const found = locateItem(menu, input)
    if (!found.parent) throw new AppError('validation_failed', `"${found.item.label}" is a top-level menu item. Photo tiles only go on a sub-item. Nothing was changed.`, [{ path: 'item_id', message: 'Not a sub-item.' }])
    const child = found.item as MenuChild
    if (input.image !== undefined) {
      if (input.image === null) delete child.image
      else {
        const row = getMedia(ctx, input.image.media_id).media
        if (row.kind === 'video') throw new AppError('validation_failed', 'A menu tile needs a photo, not a video. Use list_media with kind "image" to find one. Nothing was changed.', [{ path: 'image.media_id', message: 'Not a photo.' }])
        if (row.kind === 'document' || row.kind === 'font') throw new AppError('validation_failed', 'A menu tile needs a photo, not a file. Use list_media with kind "image" to find one. Nothing was changed.', [{ path: 'image.media_id', message: 'Not a photo.' }])
        if (!imageHasAlt(input.image, row)) throw new AppError('validation_failed', 'Give alt text (what the photo shows, for people who cannot see it), or set decorative: true if it adds nothing.', [{ path: 'image.alt', message: 'Required unless decorative.' }])
        child.image = { media: row.id, ...(input.image.alt ? { alt: input.image.alt } : {}), ...(input.image.decorative ? { decorative: true } : {}) }
      }
    }
    if (input.featured !== undefined) {
      if (input.featured) child.featured = true
      else delete child.featured
    }
  })
}

export function setBanner(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.setBannerInput>) {
  const part = findPart(ctx, 'banner')
  const banner = structuredClone(readSitePartDoc(ctx, part)) as BannerDoc
  if (input.message !== undefined) banner.message = input.message
  if (input.tone !== undefined) banner.tone = input.tone
  if (input.link !== undefined) {
    if (input.link === null) banner.link = null
    else {
      if (!!input.link.url === !!input.link.page_id) throw new AppError('validation_failed', 'The banner link needs url or page_id, not both and not neither.', [{ path: 'link', message: 'Give url or page_id.' }])
      banner.link = { label: input.link.label, target: menuTarget(input.link, ctx), ...(input.link.icon ? { icon: input.link.icon } : {}) }
    }
  }
  if (input.enabled !== undefined) banner.enabled = input.enabled
  const valid = validateSitePartDoc('banner', banner)
  if (!valid.ok) throw new AppError('validation_failed', valid.issues[0]!.message, valid.issues)
  const done = runInChange(ctx, agent, { changeId: input.change_id, title: 'Change the banner', reason: input.reason }, (h) => h.editPart(part.id, 'edit_banner', valid.doc))
  return { ...editView(ctx, agent, done.change), result: { banner_now: valid.doc } }
}

/** Change the header as its owner could: the button (create, replace, remove), its heart, the small utility link, see-through, style, appearance and menu. */
export function setHeader(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.setHeaderInput>) {
  const existing = maybeFindPart(ctx, 'header')
  const header = draftDoc<HeaderDoc>(ctx, existing, 'header')
  const changed: string[] = []
  if (input.button !== undefined) {
    if (input.button === null) header.cta = null
    else {
      if (!!input.button.url === !!input.button.page_id) throw new AppError('validation_failed', 'The button needs url or page_id, not both and not neither.', [{ path: 'button', message: 'Give url or page_id.' }])
      header.cta = { label: input.button.label, target: menuTarget(input.button, ctx), ...(input.button.icon ? { icon: input.button.icon } : {}) }
    }
    changed.push('cta')
  }
  if (input.icon !== undefined && !header.cta) {
    throw new AppError('validation_failed', 'There is no button on this header, so the heart cannot be set or cleared. Add one with `button`.', [{ path: 'icon', message: 'No header button to put a heart on.' }])
  }
  if (input.style !== undefined) {
    header.style = input.style
    changed.push('style')
  }
  if (input.appearance !== undefined) {
    header.appearance = input.appearance
    changed.push('appearance')
  }
  applyHeaderMenu(ctx, header, input, changed)
  if (input.utility !== undefined) {
    if (input.utility === null) header.utility = null
    else {
      if (!!input.utility.url === !!input.utility.page_id) throw new AppError('validation_failed', 'The utility link needs url or page_id, not both and not neither.', [{ path: 'utility', message: 'Give url or page_id.' }])
      header.utility = { label: input.utility.label, target: menuTarget(input.utility, ctx) }
    }
    changed.push('utility')
  }
  if (input.over_hero !== undefined) {
    header.overHero = input.over_hero
    changed.push('overHero')
  }
  if (input.search !== undefined) {
    header.search = input.search
    changed.push('search')
  }
  if (input.icon !== undefined && header.cta) {
    if (input.icon === null) delete header.cta.icon
    else header.cta.icon = input.icon
    changed.push('icon')
  }
  const valid = validateSitePartDoc('header', header)
  if (!valid.ok) throw new AppError('validation_failed', valid.issues[0]!.message, valid.issues)
  const done = editOrCreatePart(ctx, agent, existing, 'header', 'edit_header', input, `Change the header (${changed.join(', ')})`, valid.doc)
  return { ...editView(ctx, agent, done.change), result: { changed, header_now: valid.doc } }
}

function applyHeaderMenu(ctx: ServiceCtx, header: HeaderDoc, input: In<typeof S.setHeaderInput>, changed: string[]) {
  if (input.menu_key !== undefined) {
    requireExistingMenu(ctx, input.menu_key, 'menu_key')
    header.menuKey = input.menu_key
    changed.push('menuKey')
  }
  if (input.utility_menu_key !== undefined) {
    const key = input.utility_menu_key || null
    if (key) requireExistingMenu(ctx, key, 'utility_menu_key')
    header.utilityMenuKey = key
    changed.push('utilityMenuKey')
  }
  if (input.plugin_id !== undefined) {
    header.pluginId = input.plugin_id || null
    changed.push('pluginId')
  }
}

function applyFooterMenus(ctx: ServiceCtx, footer: FooterDoc, input: In<typeof S.setFooterInput>, changed: string[]) {
  for (const [k, field] of [['links_menu_key', 'linksMenuKey'], ['legal_menu_key', 'legalMenuKey']] as const) {
    if (input[k] !== undefined) {
      const key = input[k] || null
      if (key) requireExistingMenu(ctx, key, k)
      footer[field] = key
      changed.push(field)
    }
  }
  if (input.extra_menus !== undefined) {
    applyExtraMenus(ctx, footer, input.extra_menus)
    changed.push('extraMenus')
  }
  if (input.plugin_id !== undefined) {
    footer.pluginId = input.plugin_id || null
    changed.push('pluginId')
  }
}

function applyExtraMenus(ctx: ServiceCtx, footer: FooterDoc, rows: { key: string; title?: string }[] | null) {
  if (!rows?.length) {
    delete footer.extraMenus
    return
  }
  for (const row of rows) requireExistingMenu(ctx, row.key, 'extra_menus')
  footer.extraMenus = rows.map((row) => ({ key: row.key, ...(row.title ? { title: row.title } : {}) }))
}

/** Change the footer's words, details, layout and appearance. Brand colours and the logo are edit_brand. */
export function setFooter(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.setFooterInput>) {
  const existing = maybeFindPart(ctx, 'footer')
  const footer = draftDoc<FooterDoc>(ctx, existing, 'footer')
  const changed: string[] = []
  if (input.text_markdown !== undefined) {
    if (input.text_markdown === null || !input.text_markdown.trim()) footer.text = null
    else {
      const md = markdownToRichText(input.text_markdown)
      if (!md.ok) throw new AppError('validation_failed', md.message, [{ path: 'text_markdown', message: md.message }])
      footer.text = md.doc
    }
    changed.push('text')
  }
  if (input.contact) {
    for (const k of ['email', 'phone', 'address'] as const) if (input.contact[k] !== undefined) footer.contact[k] = input.contact[k] || null
    changed.push('contact')
  }
  if (input.social !== undefined) {
    footer.social = input.social
    changed.push('social')
  }
  if (input.layout !== undefined) {
    footer.layout = input.layout
    changed.push('layout')
  }
  if (input.appearance !== undefined) {
    footer.appearance = input.appearance
    changed.push('appearance')
  }
  if (input.tagline !== undefined) {
    footer.tagline = input.tagline ? { lead: input.tagline.lead, accent: input.tagline.accent ?? '' } : null
    changed.push('tagline')
  }
  applyFooterMenus(ctx, footer, input, changed)
  const simple = { contact_title: 'contactTitle', links_title: 'linksTitle', legal_text: 'legalText', charity_number: 'charityNumber' } as const
  for (const [k, field] of Object.entries(simple) as [keyof typeof simple, (typeof simple)[keyof typeof simple]][]) {
    if (input[k] !== undefined) {
      footer[field] = input[k] || null
      changed.push(field)
    }
  }
  if (!changed.length) throw new AppError('validation_failed', 'Say what to change: text_markdown, contact, social, layout, tagline, contact_title, links_title, links_menu_key, legal_menu_key, extra_menus, plugin_id, legal_text or charity_number.', [{ path: '(input)', message: 'Nothing to change.' }])
  const valid = validateSitePartDoc('footer', footer)
  if (!valid.ok) throw new AppError('validation_failed', valid.issues[0]!.message, valid.issues)
  const done = editOrCreatePart(ctx, agent, existing, 'footer', 'edit_footer', input, `Change the footer (${changed.join(', ')})`, valid.doc)
  return { ...editView(ctx, agent, done.change), result: { changed, footer_now: valid.doc } }
}

// ---------------------------------------------------------------------------------------------------------------------
// Decide

export function previewChange(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.previewChangeInput>) {
  const row = requireOwnChange(ctx, agent, input.change_id)
  if (row.status !== 'open') return changeView(ctx, agent, row)
  if (!changeTargets(row).length) return changeView(ctx, agent, row)
  return changeView(ctx, agent, row, evaluateChange(ctx, agent, row))
}

export function publishChange(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.publishChangeInput>) {
  const row = requireOpenForSend(ctx, agent, input.change_id)
  const r = sendChange(ctx, agent, row, { note: input.note ?? input.reason })
  return { ...changeView(ctx, agent, r.change), result: { published: r.published, status: r.status, job_id: r.jobId, message: r.message, check: r.check, ...(r.estimateSeconds ? { estimate_seconds: r.estimateSeconds } : {}) } }
}

function requireOpenForSend(ctx: ServiceCtx, agent: SignedInAgent, id: string): ChangeRow {
  if (agent.token.access !== 'draft') throw new AppError('forbidden', 'This token is read-only.')
  const row = refreshChange(ctx, requireOwnChange(ctx, agent, id))
  if (row.status !== 'open') throw new AppError('invalid_state', `Change ${row.id} is "${row.status}", so it cannot be sent again.`, undefined, { status: row.status })
  return row
}

export function discardChangeFor(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.discardChangeInput>) {
  if (agent.token.access !== 'draft') throw new AppError('forbidden', 'This token is read-only.')
  const { change: row, alreadyLive, message } = discardChange(ctx, agent, input.change_id)
  if (input.reason) audit(ctx, agent.actor, 'agent.change.discard_reason', { type: 'agent_change', id: row.id }, { tokenId: agent.token.id, reason: input.reason })
  return { ...changeView(ctx, agent, row), result: { discarded: true, already_live: alreadyLive.length > 0, message } }
}

export async function undoChangeFor(ctx: ServiceCtx, agent: SignedInAgent, input: In<typeof S.undoChangeInput>) {
  if (agent.token.access !== 'draft') throw new AppError('forbidden', 'This token is read-only.')
  const r = await undoChange(ctx, agent, input.change_id, { reason: input.reason })
  // Snapshot restore may be async (plugin registry). A content undo that only took pages offline has no undo change.
  return {
    ...changeView(ctx, agent, r.undo ?? r.original),
    result: { undone: r.published, undo_goes_live: r.published, original_change_id: input.change_id, pages_taken_offline: r.pagesTakenOffline },
  }
}

export { notFound, getAt }
export type { Path, Candidate }
