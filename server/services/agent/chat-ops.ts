// Chat-facing OPERATION handlers and the thin alias table (chat tool name → registry op).
// Chat harness names stay stable for ADR 0012 session allowlists; many also exist as registry `aliases`
// so MCP/REST can call the same handler. Invoke always resolves to the canonical Operation.
// Page mutators share applyPageOps with the agent gateway (same InternalOp shape, including component defaults).
import { and, eq, isNull, like } from 'drizzle-orm'
import { eachBlock } from '../../../shared/blocks/walk'
import { ratioFromSize } from '../../../shared/crop'
import { newId } from '../../../shared/ids'
import { findBlock } from '../../../shared/ops-columns'
import { blockAiSummary } from '../../../shared/ai/block-guide'
import { blockPropFields } from '../../../shared/blocks/library'
import type { Op } from '../../../shared/ops'
import { aiMessages, embeds, media, pages, templates } from '../../db/schema'
import { audit } from '../audit'
import { withComponentDefaults } from '../components'
import { inTx, iso, type ActingAs, type ServiceCtx } from '../context'
import { AppError } from '../errors'
import { addMemory } from '../memory'
import { resolveCrop } from '../media'
import { applyPageOps, getPage, readDoc, requirePage, slugify } from '../pages'
import { pageDetailOps } from './gateway'
import { applyPropPatch, topLevelPropUpdate } from './prop-patch'
import { publishBrand, publishPage, publishTemplate } from '../publish-now'
import { getTemplateRules } from '../templates'
import type { AiSession } from '../ai'
import { listMediaFor } from './media'
import type { Principal } from './principal'

const CHAT_REASON = 'Builder chat edit on the bound page.'

/** Chat tool name → registry OPERATION name. Identity when names already match. */
export const CHAT_ALIASES: Record<string, string> = {
  add_block: 'add_component',
  update_props: 'edit_component',
  move_block: 'move_component',
  remove_block: 'remove_component',
  set_meta: 'set_page_details',
  set_seo: 'set_page_details',
  list_blocks: 'list_components',
  list_templates: 'list_page_types',
  search_media: 'list_media',
  remember: 'add_memory',
  // Same name on the registry (chat-only or shared):
  get_page: 'get_page',
  list_embeds: 'list_embeds',
  get_brand: 'get_brand',
  run_checks: 'run_checks',
  preview_screenshot: 'preview_screenshot',
  publish: 'publish',
  create_draft: 'create_draft',
  request_upload: 'request_upload',
  crop_media: 'crop_media',
}

export function registryNameForChatTool(tool: string): string {
  return CHAT_ALIASES[tool] ?? tool
}

/** Attach the AI session so chat handlers can read the bound target without a second lookup. */
export function bindChatSession<T extends Principal>(principal: T, session: AiSession): T & { _session: AiSession } {
  return Object.assign(principal, { _session: session })
}

function sessionOf(principal: Principal): AiSession {
  const s = (principal as Principal & { _session?: AiSession })._session
  if (!s) throw new AppError('internal', 'Chat op needs a bound AI session.')
  return s
}

function boundPageId(principal: Principal): string {
  return sessionOf(principal).targetId
}

function chatActor(principal: Principal): ActingAs {
  return principal.actor
}

function applyBound(ctx: ServiceCtx, principal: Principal, ops: Op[]) {
  const pageId = boundPageId(principal)
  const page = requirePage(ctx, pageId)
  const result = applyPageOps(ctx, chatActor(principal), pageId, page.draftRevision, ops)
  return { revision: result.revision, opIds: result.opIds, blocks: [...eachBlock(result.doc.blocks)].map((visit) => ({ id: visit.block.id, type: visit.block.type })) }
}

// ---------------------------------------------------------------------------------------------------------------------
// runChat handlers for registry content ops (OT draft; same applyPageOps as ChangeHandle.editPage)

export function chatAddComponent(ctx: ServiceCtx, principal: Principal, input: { type: string; props?: Record<string, unknown>; after_block_id?: string; index?: number; column?: number; parent_id?: string }) {
  if (!ctx.registry.has(input.type)) throw new AppError('validation_failed', `"${input.type}" is not a section type.`, [{ path: 'type', message: 'Unknown section type.' }])
  return applyBound(ctx, principal, [
    {
      op: 'add_block',
      block: { type: input.type, props: withComponentDefaults(ctx, input.type, input.props ?? {}) },
      ...(input.after_block_id ? { afterBlockId: input.after_block_id } : {}),
      ...(input.index !== undefined ? { index: input.index } : {}),
      ...(input.column !== undefined ? { column: input.column } : {}),
      ...(input.parent_id ? { parentId: input.parent_id } : {}),
    },
  ])
}

export function chatEditComponent(ctx: ServiceCtx, principal: Principal, input: { block_id: string; props?: Record<string, unknown>; set?: Record<string, unknown>; unset?: string[] }) {
  const page = requirePage(ctx, boundPageId(principal))
  const block = findBlock(readDoc(ctx, page.draftVersionId!), input.block_id)?.block
  if (!block) throw new AppError('not_found', `This page has no section ${input.block_id}.`)
  const asked = Object.keys(input.props ?? {}).length + Object.keys(input.set ?? {}).length + (input.unset?.length ?? 0)
  if (!asked) throw new AppError('validation_failed', 'Give props to set or unset.', [{ path: 'props', message: 'Nothing to change.' }])
  const next = applyPropPatch(block.props, input, ctx.registry.get(block.type)?.props)
  const update = topLevelPropUpdate(block.props, next)
  if (!Object.keys(update.props).length && !update.unset.length) throw new AppError('validation_failed', 'That does not change the section.', [{ path: 'set', message: 'Nothing to change.' }])
  return applyBound(ctx, principal, [
    { op: 'update_props', blockId: block.id, props: update.props, ...(update.unset.length ? { unset: update.unset } : {}) },
  ])
}

export function chatRemoveComponent(ctx: ServiceCtx, principal: Principal, input: { block_id: string }) {
  return applyBound(ctx, principal, [{ op: 'remove_block', blockId: input.block_id }])
}

export function chatMoveComponent(ctx: ServiceCtx, principal: Principal, input: { block_id: string; to_index: number; column?: number; parent_id?: string }) {
  return applyBound(ctx, principal, [{ op: 'move_block', blockId: input.block_id, toIndex: input.to_index, ...(input.column !== undefined ? { column: input.column } : {}), ...(input.parent_id ? { parentId: input.parent_id } : {}) }])
}

export function chatSetPageDetails(
  ctx: ServiceCtx,
  principal: Principal,
  input: {
    title?: string
    slug?: string
    parentId?: string | null
    seoTitle?: string | null
    seoDescription?: string | null
    noindex?: boolean
    image?: string | null
    canonical?: string | null
    date?: string | null
    tags?: string[]
    hideFromLists?: boolean
  },
) {
  return applyBound(ctx, principal, pageDetailOps(ctx, input))
}

export function chatGetPage(ctx: ServiceCtx, principal: Principal) {
  const { page, doc, revision } = getPage(ctx, boundPageId(principal))
  return { title: page.title, path: page.path, template: page.template, revision, doc }
}

export function chatListComponents(ctx: ServiceCtx, principal: Principal) {
  const page = requirePage(ctx, boundPageId(principal))
  const rules = getTemplateRules(ctx, page.template)
  return (rules?.allowedBlocks ?? []).map((type) => {
    const def = ctx.registry.get(type)
    const guide = def ? blockAiSummary(def) : null
    return {
      type,
      label: def?.label,
      ...(def?.group ? { group: def.group } : {}),
      schema: ctx.registry.jsonSchema(type),
      required: rules?.requiredBlocks.includes(type) ?? false,
      ...(guide
        ? {
            purpose: guide.purpose,
            useWhen: guide.useWhen,
            pairsWith: guide.pairsWith,
            avoidWhen: guide.avoidWhen,
            fields: guide.fields,
            prop_fields: def ? blockPropFields(def) : [],
            good: guide.good,
            bad: guide.bad,
          }
        : {}),
    }
  })
}

export function chatListPageTypes(ctx: ServiceCtx) {
  return ctx.db.select({ key: templates.key, label: templates.label }).from(templates).where(eq(templates.siteId, ctx.siteId)).all()
}

export function chatListMedia(
  ctx: ServiceCtx,
  principal: Principal,
  input: { search?: string; query?: string; deleted?: boolean },
) {
  if (input.deleted) {
    return listMediaFor(ctx, principal.actor, {
      search: input.search ?? input.query,
      deleted: true,
      page: 1,
      page_size: 20,
    })
  }
  const q = input.search ?? input.query ?? ''
  return ctx.db
    .select({ id: media.id, filename: media.filename, alt: media.alt, width: media.width, height: media.height })
    .from(media)
    .where(and(eq(media.siteId, ctx.siteId), isNull(media.deletedAt), eq(media.status, 'ready'), q ? like(media.alt, `%${q}%`) : undefined))
    .limit(20)
    .all()
}

export function chatListEmbeds(ctx: ServiceCtx) {
  return ctx.db
    .select({ id: embeds.id, name: embeds.name, provider: embeds.provider })
    .from(embeds)
    .where(and(eq(embeds.siteId, ctx.siteId), isNull(embeds.archivedAt)))
    .all()
}

export function chatAddMemory(ctx: ServiceCtx, principal: Principal, input: { text: string; scope?: 'site' | 'user' }) {
  const text = input.text.trim().slice(0, 300)
  if (!text) throw new AppError('validation_failed', 'Nothing to remember.')
  const entry = addMemory(ctx, chatActor(principal), { scope: input.scope === 'site' ? 'site' : 'user', text })
  return { memoryId: entry.id, note: 'Saved. The person can delete it in Settings, Memory.' }
}

export function chatPublish(ctx: ServiceCtx, principal: Principal, input: { summary?: string; note?: string } = {}) {
  const session = sessionOf(principal)
  const note = typeof input.summary === 'string' && input.summary.trim() ? input.summary.trim().slice(0, 1000) : typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 1000) : undefined
  const actor = chatActor(principal)
  const sent =
    session.targetType === 'template'
      ? publishTemplate(ctx, actor, session.targetId, { note })
      : session.targetType === 'brand'
        ? publishBrand(ctx, actor, { note })
        : session.targetType === 'page'
          ? publishPage(ctx, actor, session.targetId, { note })
          : null
  if (!sent) throw new AppError('validation_failed', 'There is nothing to publish for this task.')
  return { publishing: true, publishId: sent.publishId, summary: sent.summary, warnings: sent.warnings, note: 'Queued. It goes live in about a minute.' }
}

export function chatCreateDraft(ctx: ServiceCtx, principal: Principal, input: { title?: string; template?: string; slug?: string; parentId?: string | null }) {
  const session = sessionOf(principal)
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  if (!title) throw new AppError('validation_failed', 'Give the page a title.', [{ path: 'title', message: 'Needed.' }])
  const template = typeof input.template === 'string' ? input.template : undefined
  const slugArg = typeof input.slug === 'string' ? input.slug : undefined
  const parentId = input.parentId === null ? null : typeof input.parentId === 'string' ? input.parentId : undefined
  const actor = chatActor(principal)
  return inTx(ctx, () => {
    const page = requirePage(ctx, session.targetId)
    if (template && template !== page.template) {
      if (!getTemplateRules(ctx, template)) {
        throw new AppError('validation_failed', `There is no "${template}" page type.`, [{ path: 'template', message: 'Unknown page type.' }])
      }
      ctx.db.update(pages).set({ template, updatedAt: iso(ctx) }).where(eq(pages.id, page.id)).run()
    }
    const slug = slugArg ?? (page.slug.startsWith('untitled-') ? slugify(title) : undefined)
    const current = requirePage(ctx, page.id)
    const result = applyPageOps(ctx, actor, page.id, current.draftRevision, [
      { op: 'set_meta', title, ...(slug !== undefined ? { slug } : {}), ...(parentId !== undefined ? { parentId } : {}) },
    ])
    const latest = requirePage(ctx, page.id)
    return { pageId: latest.id, title: latest.title, template: latest.template, path: latest.path, revision: result.revision }
  })
}

function recordNeedsYou(ctx: ServiceCtx, actor: ActingAs, session: AiSession, id: string, tool: string, content: Record<string, unknown>) {
  ctx.db.insert(aiMessages).values({ id, siteId: ctx.siteId, sessionId: session.id, role: 'tool', content: { tool, ...content }, createdAt: iso(ctx) }).run()
  audit(ctx, actor, 'ai.needs_you', { type: session.targetType, id: session.targetId }, { tool, requestId: id })
}

function slotOnPage(ctx: ServiceCtx, pageId: string, blockId: string, slot?: string): { ratio: string; slot: string } {
  const { doc } = getPage(ctx, pageId)
  const block = findBlock(doc, blockId)?.block
  if (!block) throw new AppError('validation_failed', "That section isn't on this page.", [{ path: 'blockId', message: 'Not on this page.' }])
  const slots = ctx.registry.get(block.type)?.imageSlots ?? {}
  const key = slot ?? Object.keys(slots)[0]
  const size = key ? slots[key] : undefined
  if (!key || !size) throw new AppError('validation_failed', "That section doesn't have an image slot.", [{ path: 'slot', message: 'No image slot.' }])
  return { slot: key, ratio: ratioFromSize(size.width, size.height) }
}

function isRect(value: unknown): value is { x: number; y: number; width: number; height: number } {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return [v.x, v.y, v.width, v.height].every((n) => typeof n === 'number' && Number.isInteger(n))
}

export function chatRequestUpload(ctx: ServiceCtx, principal: Principal, args: Record<string, unknown>) {
  const session = sessionOf(principal)
  const purpose = typeof args.purpose === 'string' ? args.purpose.trim() : ''
  const message = typeof args.message === 'string' ? args.message.trim() : ''
  if (!purpose && !message) throw new AppError('validation_failed', 'Say what photo you need and what it is for.', [{ path: 'purpose', message: 'Needed.' }])
  const blockId = typeof args.blockId === 'string' ? args.blockId : undefined
  const slot = typeof args.slot === 'string' ? args.slot : undefined
  let ratio = typeof args.ratio === 'string' ? args.ratio : undefined
  if (blockId) {
    const found = slotOnPage(ctx, session.targetId, blockId, slot)
    ratio = ratio ?? found.ratio
  }
  const requestId = newId('aiMessage', ctx.now().getTime())
  const result = {
    needsYou: 'upload' as const,
    requestId,
    purpose: purpose || message,
    message: message || purpose,
    blockId,
    slot,
    ratio,
    note: 'Shown to the person to upload. The assistant cannot upload a file for them.',
  }
  recordNeedsYou(ctx, chatActor(principal), session, requestId, 'request_upload', result)
  return result
}

export function chatCropMedia(ctx: ServiceCtx, principal: Principal, args: Record<string, unknown>) {
  const session = sessionOf(principal)
  const mediaId = typeof args.mediaId === 'string' ? args.mediaId : typeof args.media_id === 'string' ? args.media_id : ''
  if (!mediaId) throw new AppError('validation_failed', 'Pick an image to crop.', [{ path: 'mediaId', message: 'Needed.' }])
  const blockId = typeof args.blockId === 'string' ? args.blockId : undefined
  const slot = typeof args.slot === 'string' ? args.slot : undefined
  let ratio = typeof args.ratio === 'string' ? args.ratio : undefined
  if (blockId) {
    const found = slotOnPage(ctx, session.targetId, blockId, slot)
    ratio = ratio ?? found.ratio
  }
  if (!ratio) throw new AppError('validation_failed', 'Say the crop ratio, or which section slot it is for.', [{ path: 'ratio', message: 'Needed.' }])
  const rectArg = isRect(args.rect) ? args.rect : undefined
  const breakpoint = args.breakpoint === 'mobile' || args.breakpoint === 'desktop' || args.breakpoint === 'all' ? args.breakpoint : 'all'
  const resolved = resolveCrop(ctx, mediaId, { ratio, breakpoint, rect: rectArg })
  const requestId = newId('aiMessage', ctx.now().getTime())
  const result = {
    needsYou: 'approve_crop' as const,
    requestId,
    mediaId: resolved.media.id,
    ratio: resolved.ratio,
    breakpoint: resolved.breakpoint,
    rect: resolved.rect,
    suggested: !rectArg,
    blockId,
    slot,
    note: 'Shown to the person to approve. The crop is not applied until they do.',
  }
  recordNeedsYou(ctx, chatActor(principal), session, requestId, 'crop_media', result)
  return result
}

export { CHAT_REASON }

/**
 * Translate a chat tool call into registry invoke input (inject the bound page and a reason).
 * Returns the registry op name and parsed-ready raw input.
 */
export function chatArgsToInvoke(tool: string, args: Record<string, unknown>, session: AiSession): { name: string; input: Record<string, unknown> } {
  const name = registryNameForChatTool(tool)
  const page_id = session.targetId

  switch (tool) {
    case 'add_block': {
      const block = (args.block ?? {}) as { type?: string; props?: Record<string, unknown> }
      return {
        name,
        input: {
          page_id,
          type: block.type,
          props: block.props ?? {},
          ...(typeof args.afterBlockId === 'string' ? { after_block_id: args.afterBlockId } : {}),
          ...(typeof args.index === 'number' ? { index: args.index } : {}),
          ...(typeof args.column === 'number' ? { column: args.column } : {}),
          ...(typeof args.parentId === 'string' ? { parent_id: args.parentId } : {}),
          reason: CHAT_REASON,
        },
      }
    }
    case 'update_props':
      return {
        name,
        input: {
          page_id,
          block_id: args.blockId,
          props: args.props ?? {},
          ...(Array.isArray(args.unset) ? { unset: args.unset } : {}),
          reason: CHAT_REASON,
        },
      }
    case 'move_block':
      return { name, input: { page_id, block_id: args.blockId, to_index: args.toIndex, ...(typeof args.column === 'number' ? { column: args.column } : {}), ...(typeof args.parentId === 'string' ? { parent_id: args.parentId } : {}), reason: CHAT_REASON } }
    case 'remove_block':
      return { name, input: { page_id, block_id: args.blockId, reason: CHAT_REASON } }
    case 'set_meta':
      return {
        name,
        input: {
          pageId: page_id,
          ...(typeof args.title === 'string' ? { title: args.title } : {}),
          ...(typeof args.slug === 'string' ? { slug: args.slug } : {}),
          ...(args.parentId !== undefined ? { parentId: args.parentId } : {}),
          reason: CHAT_REASON,
        },
      }
    case 'set_seo':
      return {
        name,
        input: {
          pageId: page_id,
          ...(args.title !== undefined ? { seoTitle: args.title } : {}),
          ...(args.description !== undefined ? { seoDescription: args.description } : {}),
          ...(args.noindex !== undefined ? { noindex: args.noindex } : {}),
          ...(args.hideFromSearch !== undefined ? { hideFromSearch: args.hideFromSearch } : {}),
          ...(args.image !== undefined ? { image: args.image } : {}),
          ...(args.canonical !== undefined ? { canonical: args.canonical } : {}),
          reason: CHAT_REASON,
        },
      }
    case 'search_media':
      return { name, input: { search: typeof args.query === 'string' ? args.query : '' } }
    case 'remember':
      return {
        name,
        input: {
          text: args.text,
          scope: args.scope === 'site' ? 'site' : 'user',
          reason: CHAT_REASON,
        },
      }
    case 'publish':
      return { name, input: { ...(typeof args.summary === 'string' ? { summary: args.summary } : {}) } }
    case 'create_draft':
    case 'request_upload':
    case 'crop_media':
    case 'get_page':
    case 'list_blocks':
    case 'list_templates':
    case 'list_embeds':
    case 'get_brand':
    case 'run_checks':
    case 'preview_screenshot':
      return { name, input: { ...args } }
    default:
      return { name, input: { ...args, page_id, reason: CHAT_REASON } }
  }
}
