// GUI adapters for pages (list/create/get/publish), admin agent-changes, reviews, preview-links.
// Builder shapes stay camelCase; can() lives here or in the core service (via:'gui').
import { z } from 'zod'
import { CHANGE_STATUSES, PREVIEW_LINK_SUBJECTS } from '../../db/schema'
import { WORKFLOW_STATES, REVIEW_STATES } from '../../../shared/workflow'
import { can } from '../../../shared/roles'
import type { ServiceCtx } from '../context'
import { AppError, forbidden } from '../errors'
import { checkpoint, createPage, getPage, getVersion, listPages, requirePage } from '../pages'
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
import { requireChange } from './changes'
import type { Principal } from './principal'
import { undoSnapshotChange } from './snapshot-changes'
import { findDeletePageChangeId } from './undo-pages'

const none = z.object({}).strict()

function need(principal: Principal, action: Parameters<typeof can>[1], what: string): void {
  if (!can(principal.actor, action)) throw forbidden(`You may not ${what}.`)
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
  reviewStub: none,
  previewLinksStatus: none,
  listPreviewLinks: z
    .object({
      subjectType: z.enum(PREVIEW_LINK_SUBJECTS),
      subjectId: z.string().min(1).max(80),
    })
    .strict(),
  createPreviewLink: z
    .object({
      subjectType: z.enum(PREVIEW_LINK_SUBJECTS),
      subjectId: z.string().min(1).max(80),
      days: z.number().int().min(1).max(PREVIEW_LINK_MAX_DAYS).optional(),
      label: z.string().trim().max(PREVIEW_LINK_LABEL_MAX).nullable().optional(),
    })
    .strict(),
  revokePreviewLink: z.object({ link_id: z.string().trim().min(1).max(80) }).strict(),
  revokeAllPreviewLinks: none,
  /** MCP / agent REST: snake_case twin of the builder GUI schemas above. */
  listPreviewLinksAgent: z
    .object({
      subject_type: z.enum(PREVIEW_LINK_SUBJECTS).meta({ description: 'page (a draft page) or change (an agent change).', examples: ['page'] }),
      subject_id: z.string().trim().min(1).max(80).meta({ description: 'The page id or change id to list links for.', examples: ['pg_01K...'] }),
    })
    .strict(),
  createPreviewLinkAgent: z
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
  revokePreviewLinkAgent: z
    .object({
      link_id: z.string().trim().min(1).max(80).meta({ description: 'The link id from list_preview_links.', examples: ['pvl_01K...'] }),
    })
    .strict(),
  /** Builder bin Restore: undo the matching delete_page snapshot (not an MCP tool). */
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
    return getPage(ctx, input.page_id)
  },
  createPage: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.createPage>) => {
    const { page, doc } = createPage(ctx, principal.actor, input)
    return { page, doc, revision: page.draftRevision }
  },
  publishPage: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.publishPage>) =>
    publishPage(ctx, principal.actor, input.page_id, { note: input.note, overrideReason: input.overrideReason }),
  checkpointPage: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.checkpointPage>) =>
    checkpoint(ctx, principal.actor, input.page_id, input.summary),
  getPageVersion: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.getPageVersion>) => {
    need(principal, 'page.read', 'read pages')
    return getVersion(ctx, input.page_id, input.version_id)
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
  restorePageFromBin: async (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.restorePageFromBin>) => {
    need(principal, 'page.restoreFromBin', 'restore pages from the bin')
    const changeId = findDeletePageChangeId(ctx, input.page_id)
    if (!changeId) {
      throw new AppError('conflict', 'Cannot restore this page: there is no undoable delete in the change log (it may have been purged).', undefined, {
        conflicts: [input.page_id],
      })
    }
    const row = requireChange(ctx, changeId)
    const beforePath = (row.snapshot as { before?: { path?: string } } | null)?.before?.path
    const r = await undoSnapshotChange(ctx, row, { reason: 'Restored from the bin.', actor: principal.actor })
    const page = requirePage(ctx, input.page_id)
    const moved = !!beforePath && page.path !== beforePath
    return {
      ok: true as const,
      page,
      moved,
      page_id: input.page_id,
      undo_change_id: r.undoId,
      original_change_id: r.originalId,
    }
  },
  previewAgentChange: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.previewAgentChange>) =>
    previewForAdmin(ctx, principal.actor, input.change_id),
  listReviews: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.listReviews>) => ({
    items: listReviews(ctx, principal.actor, input.state),
  }),
  getReview: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.getReview>) =>
    getReview(ctx, principal.actor, input.review_id),
  addReviewComment: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.addReviewComment>) =>
    addReviewComment(ctx, principal.actor, input.review_id, input.body, input.blockId),
  reviewApproveRemoved: (_ctx: ServiceCtx, principal: Principal) => {
    if (!principal.actor) throw forbidden()
    throw new AppError('invalid_state', 'Approvals were removed. Click Publish on the page, site part, brand or page type instead.')
  },
  reviewSendBackRemoved: (_ctx: ServiceCtx, principal: Principal) => {
    if (!principal.actor) throw forbidden()
    throw new AppError('invalid_state', 'Approvals were removed. Click Publish on the page, site part, brand or page type instead.')
  },
  previewLinksStatus: (ctx: ServiceCtx, _principal: Principal) => previewLinksStatus(ctx),
  listPreviewLinks: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.listPreviewLinks>) => ({
    ...previewLinksStatus(ctx),
    links: listPreviewLinks(ctx, principal.actor, { type: input.subjectType, id: input.subjectId }),
  }),
  createPreviewLink: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.createPreviewLink>) =>
    createPreviewLink(ctx, principal.actor, {
      subject: { type: input.subjectType, id: input.subjectId },
      days: input.days ?? PREVIEW_LINK_DEFAULT_DAYS,
      label: input.label,
    }),
  revokePreviewLink: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiContentI.revokePreviewLink>) => ({
    link: revokePreviewLink(ctx, principal.actor, input.link_id),
  }),
  revokeAllPreviewLinks: (ctx: ServiceCtx, principal: Principal) => revokeAllPreviewLinks(ctx, principal.actor),
  listPreviewLinksAgent: (ctx: ServiceCtx, agent: { actor: Principal['actor'] }, input: z.output<typeof GuiContentI.listPreviewLinksAgent>) => ({
    ...previewLinksStatus(ctx),
    links: listPreviewLinks(ctx, agent.actor, { type: input.subject_type, id: input.subject_id }),
  }),
  createPreviewLinkAgent: (ctx: ServiceCtx, agent: { actor: Principal['actor'] }, input: z.output<typeof GuiContentI.createPreviewLinkAgent>) =>
    createPreviewLink(ctx, agent.actor, {
      subject: { type: input.subject_type, id: input.subject_id },
      days: input.days ?? PREVIEW_LINK_DEFAULT_DAYS,
      label: input.label,
    }),
  revokePreviewLinkAgent: (ctx: ServiceCtx, agent: { actor: Principal['actor'] }, input: z.output<typeof GuiContentI.revokePreviewLinkAgent>) => ({
    link: revokePreviewLink(ctx, agent.actor, input.link_id),
  }),
}
