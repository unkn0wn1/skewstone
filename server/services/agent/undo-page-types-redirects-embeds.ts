// Snapshot capture/restore for page types, redirects and embeds (ADR 0029).
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { changes, embeds, pages, redirects, templates } from '../../db/schema'
import { audit } from '../audit'
import { enqueueJob } from '../jobs'
import { publishTemplate } from '../publish-now'
import { deleteRedirect } from '../redirects'
import { iso, type ActingAs, type ServiceCtx } from '../context'
import { AppError } from '../errors'
import { editTemplate, listTemplates, readTemplateDoc, requireTemplate } from '../templates'
import { undoSnapshotChange } from './snapshot-changes'
import type { OperationUndo } from './undo'

function templateIdOf(ctx: ServiceCtx, input: unknown): string {
  const raw = input as { id?: string; key?: string; template_id?: string }
  if (raw.template_id) return raw.template_id
  if (raw.id) return raw.id
  if (raw.key) {
    const row = listTemplates(ctx).find((t) => t.key === raw.key)
    if (!row) throw new AppError('not_found', 'No page type matches.')
    return row.id
  }
  throw new AppError('validation_failed', 'Give a page type id or key.')
}

function redirectIdOf(input: unknown): string {
  const raw = input as { redirect_id?: string; redirectId?: string }
  return raw.redirect_id ?? raw.redirectId ?? ''
}

function embedIdOf(input: unknown): string {
  const raw = input as { embed_id?: string; embedId?: string; id?: string }
  return raw.embed_id ?? raw.embedId ?? raw.id ?? ''
}

export const publishPageTypeUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = templateIdOf(ctx, input)
    const pack = requireTemplate(ctx, id)
    return { templateId: id, beforePublishedVersionId: pack.publishedVersionId }
  },
  after: (ctx, input, _result, before) => {
    const id = templateIdOf(ctx, input)
    const pack = requireTemplate(ctx, id)
    return { ...(before as object), afterVersionId: pack.draftVersionId }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as { templateId: string; beforePublishedVersionId: string | null; afterVersionId?: string | null }
    const pack = requireTemplate(ctx, s.templateId)
    if (s.afterVersionId && pack.publishedVersionId && pack.publishedVersionId !== s.afterVersionId) {
      throw new AppError('conflict', 'Cannot undo this page type publish: it was published again since.', undefined, { conflicts: ['page_type'] })
    }
    if (!s.beforePublishedVersionId) {
      ctx.db.update(templates).set({ publishedVersionId: null, updatedAt: iso(ctx) }).where(eq(templates.id, pack.id)).run()
      enqueueJob(ctx, 'purge_cache', { tags: ['shell'] }, { createdBy: actor.id })
      return
    }
    const doc = readTemplateDoc(ctx, pack, s.beforePublishedVersionId)
    editTemplate(ctx, actor, pack.id, pack.draftRevision, doc)
    const fresh = requireTemplate(ctx, pack.id)
    if (fresh.draftVersionId === fresh.publishedVersionId) {
      ctx.db.update(templates).set({ publishedVersionId: null }).where(eq(templates.id, fresh.id)).run()
    }
    publishTemplate(ctx, actor, pack.id, { note: `Undo page type publish (restore ${s.beforePublishedVersionId}).` })
  },
}

export const createRedirectUndo: OperationUndo = {
  kind: 'snapshot',
  capture: () => ({}),
  after: (_ctx, _input, result, before) => {
    const created = result as { id?: string }
    return { ...(before as object), redirectId: created.id ?? null }
  },
  restore: (ctx, snap, actor) => {
    const id = (snap as { redirectId?: string | null }).redirectId
    if (!id) return
    const row = ctx.db.select().from(redirects).where(and(eq(redirects.id, id), eq(redirects.siteId, ctx.siteId))).get()
    if (!row) return
    deleteRedirect(ctx, actor, id)
  },
}

export const deleteRedirectUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = redirectIdOf(input)
    const row = ctx.db.select().from(redirects).where(and(eq(redirects.id, id), eq(redirects.siteId, ctx.siteId))).get()
    if (!row) return { missing: true }
    return {
      id: row.id,
      fromPath: row.fromPath,
      toPath: row.toPath,
      statusCode: row.statusCode,
      source: row.source,
      createdAt: row.createdAt,
    }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as {
      missing?: boolean
      id: string
      fromPath: string
      toPath: string
      statusCode: number
      source: 'manual' | 'slug_change' | 'unpublish'
      createdAt: string
    }
    if (s.missing) return
    if (ctx.db.select().from(redirects).where(and(eq(redirects.id, s.id), eq(redirects.siteId, ctx.siteId))).get()) return
    const taken = ctx.db.select().from(redirects).where(and(eq(redirects.siteId, ctx.siteId), eq(redirects.fromPath, s.fromPath))).get()
    if (taken) {
      throw new AppError('conflict', 'Cannot undo this redirect delete: another redirect now uses that address.', undefined, { conflicts: ['redirect'] })
    }
    const live = ctx.db
      .select({ id: pages.id })
      .from(pages)
      .where(and(eq(pages.siteId, ctx.siteId), eq(pages.publishedPath, s.fromPath), isNotNull(pages.publishedVersionId)))
      .get()
    if (live) {
      throw new AppError('conflict', 'Cannot undo this redirect delete: a live page now uses that address.', undefined, { conflicts: ['redirect'] })
    }
    ctx.db
      .insert(redirects)
      .values({
        id: s.id,
        siteId: ctx.siteId,
        fromPath: s.fromPath,
        toPath: s.toPath,
        statusCode: s.statusCode,
        source: s.source,
        createdAt: s.createdAt,
      })
      .run()
    audit(ctx, actor, 'redirect.created', { type: 'redirect', id: s.id }, { fromPath: s.fromPath, toPath: s.toPath, statusCode: s.statusCode, via: 'undo' })
  },
}

export const createEmbedUndo: OperationUndo = {
  kind: 'snapshot',
  capture: () => ({}),
  after: (_ctx, _input, result, before) => {
    const created = result as { id?: string }
    return { ...(before as object), embedId: created.id ?? null }
  },
  restore: (ctx, snap, actor) => {
    const id = (snap as { embedId?: string | null }).embedId
    if (!id) return
    const row = ctx.db.select().from(embeds).where(and(eq(embeds.id, id), eq(embeds.siteId, ctx.siteId), isNull(embeds.archivedAt))).get()
    if (!row) return
    ctx.db.update(embeds).set({ archivedAt: iso(ctx) }).where(eq(embeds.id, id)).run()
    audit(ctx, actor, 'embed.archived', { type: 'embed', id }, { provider: row.provider, via: 'undo' })
  },
}

export const archiveEmbedUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = embedIdOf(input)
    const row = ctx.db.select().from(embeds).where(and(eq(embeds.id, id), eq(embeds.siteId, ctx.siteId), isNull(embeds.archivedAt))).get()
    return { embedId: id, hadRow: !!row }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as { embedId: string; hadRow?: boolean }
    if (!s.hadRow) return
    const row = ctx.db.select().from(embeds).where(and(eq(embeds.id, s.embedId), eq(embeds.siteId, ctx.siteId))).get()
    if (!row || !row.archivedAt) return
    ctx.db.update(embeds).set({ archivedAt: null }).where(eq(embeds.id, s.embedId)).run()
    audit(ctx, actor, 'embed.created', { type: 'embed', id: s.embedId }, { provider: row.provider, via: 'undo' })
  },
}

export const updateEmbedUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = embedIdOf(input)
    const row = ctx.db.select().from(embeds).where(and(eq(embeds.id, id), eq(embeds.siteId, ctx.siteId), isNull(embeds.archivedAt))).get()
    return { embedId: id, config: row?.config ?? null }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as { embedId: string; config: Record<string, unknown> | null }
    if (!s.config) return
    const row = ctx.db.select().from(embeds).where(and(eq(embeds.id, s.embedId), eq(embeds.siteId, ctx.siteId), isNull(embeds.archivedAt))).get()
    if (!row) return
    ctx.db.update(embeds).set({ config: s.config }).where(eq(embeds.id, s.embedId)).run()
    audit(ctx, actor, 'embed.updated', { type: 'embed', id: s.embedId }, { provider: row.provider, via: 'undo' })
  },
}

/** Latest published snapshot for this embed. undo_change restores the same row. */
export function undoRecordedUpdateEmbed(ctx: ServiceCtx, actor: ActingAs, embedId: string, reason: string) {
  const row = ctx.db
    .select()
    .from(changes)
    .where(and(eq(changes.siteId, ctx.siteId), eq(changes.kind, 'snapshot'), eq(changes.status, 'published'), eq(changes.title, 'update_embed')))
    .all()
    .filter((item) => (item.snapshot as { input?: { embed_id?: string } } | null)?.input?.embed_id === embedId)
    .at(-1)
  if (!row) throw new AppError('invalid_state', 'There is nothing to undo.')
  return undoSnapshotChange(ctx, row, { reason, actor })
}
