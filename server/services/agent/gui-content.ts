// GUI adapters for pages (list/create/get/publish), admin agent-changes, reviews, preview-links.
// Builder shapes stay camelCase except preview-links (one shared snake_case schema with MCP).
// can() lives here or in the core service (via:'gui').
import { z } from 'zod'
import { CHANGE_STATUSES } from '../../../shared/changes'
import { PREVIEW_LINK_SUBJECTS } from '../../../shared/preview-links'
import { WORKFLOW_STATES, REVIEW_STATES } from '../../../shared/workflow'
import { can } from '../../../shared/roles'
import type { ServiceCtx } from '../context'
import { AppError, forbidden } from '../errors'
import { checkpoint, createPage, getPage, getVersion, listPages, requirePage } from '../pages'
import { pageAffordances } from '../policy/affordances'
import { publishPage } from '../publish-now'
import {
  PREVIEW_LINK_DEFAULT_DAYS,
  PREVIEW_LINK_LABEL_MAX,
  PREVIEW_LINK_MAX_DAYS,
  createPreviewLink,
  listPreviewLinks,
  previewLinksStatus,
  revokeAllPreviewLinks,
  revokePreviewLink,
} from '../preview-links'
import { addReviewComment, getReview, listReviews } from '../reviews'
import { adminUndoChange, getAnyChange, listAllChanges, previewForAdmin } from './admin'
import { stagePages } from './gateway'
import { BUILDER_CHANGE_REASON, discardAuthoredChange, inputId, publishOwnedChangeOr, runInChangeAs, undoAuthoredChange, type ChangeAuthor, requireChange } from './changes'
import type { Principal } from './principal'
import { undoSnapshotChange } from './snapshot-changes'
import { findDeletePageChangeId } from './undo-pages'

const none = z.object({}).strict()

function need(principal: Principal, action: Parameters<typeof can>[1], what: string): void {
  if (!can(principal.actor, action)) throw forbidden(`You may not ${what}.`)
}

function sessionAuthor(principal: Principal): ChangeAuthor {
  return { actor: principal.actor, token: null, sessionId: principal.sessionId ?? null }
}

export const GuiContentI = {
  listPages: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().max(200).optional(),
      state: z.enum(WORKFLOW_STATES).optional(),
      template: z.string().max(64).optional(),
      parentId: z.string().max(64).optional(),
      deleted: z.coerce.boolean().optional(),
    })
    .strict(),
  getPage: z.object({ page_id: z.string().trim().min(1).max(80) }).strict(),
  createPage: z
    .object({
      title: z.string().trim().min(1).max(120),
      template: z.string().min(1).max(64),
      parentId: z.string().max(64).nullish(),
      slug: z.string().max(80).optional(),
    })
    .strict(),
  publishPage: z
    .object({
      page_id: z.string().trim().min(1).max(80),
      note: z.string().trim().max(1000).optional(),
      overrideReason: z.string().trim().min(5).max(500).optional(),
    })
    .strict(),
  checkpointPage: z
    .object({
      page_id: z.string().trim().min(1).max(80),
      summary: z.string().trim().min(1).max(200),
    })
    .strict(),
  getPageVersion: z
    .object({
      page_id: z.string().trim().min(1).max(80),
      version_id: z.string().trim().min(1).max(80),
    })
    .strict(),
  listAgentChanges: z
    .object({
      status: z.enum(CHANGE_STATUSES).optional(),
      tokenId: z.string().max(80).optional(),
      limit: z.coerce.number().int().min(1).max(200).optional(),
    })
    .strict(),
  getAgentChange: z.object({ change_id: z.string().trim().min(1).max(80) }).strict(),
  adminUndoAgentChange: z
    .object({
      change_id: z.string().trim().min(1).max(80),
      reason: z.string().trim().min(5).max(500),
    })
    .strict(),
  previewAgentChange: z.object({ change_id: z.string().trim().min(1).max(80) }).strict(),
  listReviews: z.object({ state: z.enum(REVIEW_STATES).optional() }).strict(),
  getReview: z.object({ review_id: z.string().trim().min(1).max(80) }).strict(),
  addReviewComment: z
    .object({
      review_id: z.string().trim().min(1).max(80),
      body: z.string().trim().min(1).max(2000),
      blockId: z.string().max(32).optional(),
    })
    .strict(),
  previewLinksStatus: none,
  /** One snake_case schema for GUI HTTP + MCP (no camelCase twin). */
  listPreviewLinks: z
    .object({
      subject_type: z.enum(PREVIEW_LINK_SUBJECTS).meta({ description: 'page (a draft page) or change (an agent change).', examples: ['page'] }),
      subject_id: z.string().trim().min(1).max(80).meta({ description: 'The page id or change id to list links for.', examples: ['pg_01K...'] }),
    })
    .strict(),
  createPreviewLink: z
    .object({
      subject_type: z.enum(PREVIEW_LINK_SUBJECTS).meta({ description: 'page (a draft page) or change (an agent change).', examples: ['page'] }),
      subject_id: z.string().trim().min(1).max(80).meta({ description: 'The page id or change id to share.', examples: ['pg_01K...'] }),
      days: z
        .number()
        .int()
        .min(1)
        .max(PREVIEW_LINK_MAX_DAYS)
        .optional()
        .meta({ description: `How many days the link lasts (1–${PREVIEW_LINK_MAX_DAYS}). Default ${PREVIEW_LINK_DEFAULT_DAYS}.` }),
      label: z.string().trim().max(PREVIEW_LINK_LABEL_MAX).nullable().optional().meta({ description: 'Optional short label so people can tell links apart.' }),
    })
    .strict(),
  revokePreviewLink: z
    .object({
      link_id: z.string().trim().min(1).max(80).meta({ description: 'The link id from list_preview_links.', examples: ['pvl_01K...'] }),
    })
    .strict(),
  revokeAllPreviewLinks: none,
  /** Builder bin Restore: undo the matching delete_page snapshot. The MCP tool is the same op and adds reason. */
  restorePageFromBin: z.object({ page_id: z.string().trim().min(1).max(80) }).strict(),
}

export const GuiContent = {
  listPages: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.listPages>) => {
    if (input.deleted) need(principal, 'page.restoreFromBin', 'see the bin')
    else need(principal, 'page.read', 'read pages')
    return listPages(ctx, {
      search: input.search,
      state: input.state,
      template: input.template,
      parentId: input.parentId,
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 25,
      deleted: input.deleted,
    })
  },
  getPage: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.getPage>) => {
    need(principal, 'page.read', 'read pages')
    const found = getPage(ctx, input.page_id)
    return { ...found, affordances: pageAffordances(principal.actor, found.page) }
  },
  createPage: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.createPage>) => {
    const done = runInChangeAs(ctx, sessionAuthor(principal), { title: `Create page: ${input.title}`, reason: BUILDER_CHANGE_REASON }, (h) => {
      const created = createPage(ctx, h.actor, input)
      h.addCreatedPage({ id: created.page.id, title: created.page.title, path: created.page.path, draftRevision: created.page.draftRevision, template: created.page.template }, 'create_page')
      return created
    })
    const { page, doc } = done.result
    return { page, doc, revision: page.draftRevision, changeId: done.change.id }
  },
  createPages: (ctx: ServiceCtx, principal: Principal, input: { pages: Parameters<typeof stagePages>[2]['pages']; change_id?: string }) => {
    need(principal, 'page.edit', 'create pages')
    const done = stagePages(ctx, sessionAuthor(principal), { pages: input.pages, change_id: input.change_id, reason: BUILDER_CHANGE_REASON })
    return { change_id: done.change.id, ...done.result }
  },
  publishPage: (ctx: ServiceCtx, principal: Principal, input: { page_id?: string; pageId?: string; note?: string; overrideReason?: string }) => {
    const pageId = inputId(input, ['pageId', 'page_id'])
    return publishOwnedChangeOr(ctx, principal, { type: 'page', id: pageId }, { note: input.note, overrideReason: input.overrideReason }, () =>
      publishPage(ctx, principal.actor, pageId, { note: input.note, overrideReason: input.overrideReason }),
    )
  },
  undoChange: (ctx: ServiceCtx, principal: Principal, input: { change_id: string; reason: string }) =>
    undoAuthoredChange(ctx, sessionAuthor(principal), input.change_id, { reason: input.reason }).then((r) => ({
      result: { undone: r.published, undo_goes_live: r.published, original_change_id: input.change_id, pages_taken_offline: r.pagesTakenOffline },
    })),
  discardChange: (ctx: ServiceCtx, principal: Principal, input: { change_id: string; reason?: string }) => {
    const { change: row, alreadyLive, message } = discardAuthoredChange(ctx, sessionAuthor(principal), input.change_id)
    return { result: { discarded: true, status: row.status, alreadyLive: alreadyLive.length > 0, message } }
  },
  checkpointPage: (ctx: ServiceCtx, principal: Principal, input: { page_id?: string; pageId?: string; summary: string }) =>
    checkpoint(ctx, principal.actor, inputId(input, ['pageId', 'page_id']), input.summary),
  getPageVersion: (ctx: ServiceCtx, principal: Principal, input: { page_id?: string; pageId?: string; version_id?: string; versionId?: string }) => {
    need(principal, 'page.read', 'read pages')
    return getVersion(ctx, inputId(input, ['pageId', 'page_id']), inputId(input, ['versionId', 'version_id']))
  },
  listAgentChanges: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.listAgentChanges>) => ({
    changes: listAllChanges(ctx, principal.actor, {
      status: input.status,
      tokenId: input.tokenId,
      limit: input.limit ?? 50,
    }),
  }),
  getAgentChange: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.getAgentChange>) =>
    getAnyChange(ctx, principal.actor, input.change_id),
  adminUndoAgentChange: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.adminUndoAgentChange>) =>
    adminUndoChange(ctx, principal.actor, input.change_id, input.reason),
  restorePageFromBin: async (ctx: ServiceCtx, principal: Principal, input: { page_id?: string; pageId?: string }) => {
    need(principal, 'page.restoreFromBin', 'restore pages from the bin')
    const pageId = inputId(input, ['pageId', 'page_id'])
    const changeId = findDeletePageChangeId(ctx, pageId)
    if (!changeId) {
      throw new AppError('conflict', 'Cannot restore this page: there is no undoable delete in the change log (it may have been purged).', undefined, {
        conflicts: [pageId],
      })
    }
    const row = requireChange(ctx, changeId)
    const beforePath = (row.snapshot as { before?: { path?: string } } | null)?.before?.path
    const r = await undoSnapshotChange(ctx, row, { reason: 'Restored from the bin.', actor: principal.actor })
    const page = requirePage(ctx, pageId)
    const moved = !!beforePath && page.path !== beforePath
    return {
      ok: true as const,
      page,
      moved,
      page_id: pageId,
      undo_change_id: r.undoId,
      original_change_id: r.originalId,
    }
  },
  previewAgentChange: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.previewAgentChange>) =>
    previewForAdmin(ctx, principal.actor, input.change_id),
  listReviews: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.listReviews>) => ({
    items: listReviews(ctx, principal.actor, input.state),
  }),
  getReview: (ctx: ServiceCtx, principal: Principal, input: { review_id?: string; reviewId?: string }) =>
    getReview(ctx, principal.actor, inputId(input, ['reviewId', 'review_id'])),
  addReviewComment: (ctx: ServiceCtx, principal: Principal, input: { review_id?: string; reviewId?: string; body: string; blockId?: string; block_id?: string }) =>
    addReviewComment(ctx, principal.actor, inputId(input, ['reviewId', 'review_id']), input.body, input.blockId ?? input.block_id),
  previewLinksStatus: (ctx: ServiceCtx) => previewLinksStatus(ctx),
  listPreviewLinks: (ctx: ServiceCtx, principal: { actor: Principal['actor'] }, input: z.output<typeof GuiContentI.listPreviewLinks>) => ({
    ...previewLinksStatus(ctx),
    links: listPreviewLinks(ctx, principal.actor, { type: input.subject_type, id: input.subject_id }),
  }),
  createPreviewLink: (ctx: ServiceCtx, principal: { actor: Principal['actor'] }, input: z.output<typeof GuiContentI.createPreviewLink>) =>
    createPreviewLink(ctx, principal.actor, {
      subject: { type: input.subject_type, id: input.subject_id },
      days: input.days ?? PREVIEW_LINK_DEFAULT_DAYS,
      label: input.label,
    }),
  revokePreviewLink: (ctx: ServiceCtx, principal: { actor: Principal['actor'] }, input: z.output<typeof GuiContentI.revokePreviewLink>) => ({
    link: revokePreviewLink(ctx, principal.actor, input.link_id),
  }),
  revokeAllPreviewLinks: (ctx: ServiceCtx, principal: Principal) => revokeAllPreviewLinks(ctx, principal.actor),
}
