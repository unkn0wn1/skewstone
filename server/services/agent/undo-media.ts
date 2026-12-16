// Snapshot capture/restore for media metadata / upload / soft-delete (ADR 0029).
// Delete bins the row; undo_change restores it (no separate restore op).
import { and, eq } from 'drizzle-orm'
import { newId } from '../../../shared/ids'
import { changes, media, mediaCrops } from '../../db/schema'
import type { ActingAs, ServiceCtx } from '../context'
import { AppError, notFound } from '../errors'
import { undoSnapshotChange } from './snapshot-changes'
import { binMedia, restoreMediaFromBin, updateMedia, type MediaRow } from '../media'
import type { OperationUndo } from './undo'

function mediaIdOf(input: unknown): string {
  const raw = input as { media_id?: string; mediaId?: string }
  return raw.media_id ?? raw.mediaId ?? ''
}

function liveRow(ctx: ServiceCtx, id: string): MediaRow {
  const row = ctx.db.select().from(media).where(and(eq(media.id, id), eq(media.siteId, ctx.siteId))).get()
  if (!row || row.deletedAt) throw notFound('That image')
  return row
}

type MetaSnap = { mediaId: string; alt: string | null; decorative: boolean; focalX: number | null; focalY: number | null }

function captureMeta(ctx: ServiceCtx, input: unknown): MetaSnap {
  const id = mediaIdOf(input)
  const row = liveRow(ctx, id)
  return { mediaId: id, alt: row.alt, decorative: row.decorative, focalX: row.focalX, focalY: row.focalY }
}

function restoreMeta(ctx: ServiceCtx, snap: unknown, actor: ActingAs) {
  const s = snap as MetaSnap
  updateMedia(ctx, actor, s.mediaId, {
    alt: s.alt,
    decorative: s.decorative,
    focalX: s.focalX,
    focalY: s.focalY,
  })
}

/** Latest published snapshot for this photo and operation. undo_change restores the same row. */
function undoRecorded(ctx: ServiceCtx, actor: ActingAs, title: string, mediaId: string, reason: string) {
  const row = ctx.db
    .select()
    .from(changes)
    .where(and(eq(changes.siteId, ctx.siteId), eq(changes.kind, 'snapshot'), eq(changes.status, 'published'), eq(changes.title, title)))
    .all()
    .filter((item) => (item.snapshot as { input?: { media_id?: string } } | null)?.input?.media_id === mediaId)
    .at(-1)
  if (!row) throw new AppError('invalid_state', 'There is nothing to undo.')
  return undoSnapshotChange(ctx, row, { reason, actor })
}

export function undoRecordedAlt(ctx: ServiceCtx, actor: ActingAs, mediaId: string, reason: string) {
  return undoRecorded(ctx, actor, 'set_alt_text', mediaId, reason)
}

export function undoRecordedFocal(ctx: ServiceCtx, actor: ActingAs, mediaId: string, reason: string) {
  return undoRecorded(ctx, actor, 'set_media_focal_point', mediaId, reason)
}

export function undoRecordedCrop(ctx: ServiceCtx, actor: ActingAs, mediaId: string, reason: string) {
  return undoRecorded(ctx, actor, 'approve_media_crop', mediaId, reason)
}

export function undoRecordedDelete(ctx: ServiceCtx, actor: ActingAs, mediaId: string, reason: string) {
  return undoRecorded(ctx, actor, 'delete_media', mediaId, reason)
}

function sameMediaKeys(left: readonly string[] | undefined, right: readonly string[]): boolean {
  return !!left && left.length === right.length && left.every((key, index) => key === right[index])
}

type UploadFile = { filename: string; data_base64: string; alt?: string; decorative?: boolean; focal?: { x: number; y: number } }

function sameUploadFile(left: UploadFile, right: UploadFile): boolean {
  return left.filename === right.filename
    && left.data_base64 === right.data_base64
    && left.alt === right.alt
    && left.decorative === right.decorative
    && left.focal?.x === right.focal?.x
    && left.focal?.y === right.focal?.y
}

export function undoRecordedUpload(ctx: ServiceCtx, actor: ActingAs, files: readonly UploadFile[], reason: string) {
  const row = ctx.db
    .select()
    .from(changes)
    .where(and(eq(changes.siteId, ctx.siteId), eq(changes.kind, 'snapshot'), eq(changes.status, 'published'), eq(changes.title, 'upload_media')))
    .all()
    .filter((item) => {
      const input = (item.snapshot as { input?: { files?: UploadFile[]; reason?: string } } | null)?.input
      return input?.reason === reason && !!input.files && input.files.length === files.length && input.files.every((file, index) => sameUploadFile(file, files[index]!))
    })
    .at(-1)
  if (!row) throw new AppError('invalid_state', 'There is nothing to undo.')
  return undoSnapshotChange(ctx, row, { reason, actor })
}

export function undoRecordedKitImport(ctx: ServiceCtx, actor: ActingAs, key: string, mediaKeys: readonly string[], reason: string) {
  const row = ctx.db
    .select()
    .from(changes)
    .where(and(eq(changes.siteId, ctx.siteId), eq(changes.kind, 'snapshot'), eq(changes.status, 'published'), eq(changes.title, 'import_kit_media')))
    .all()
    .filter((item) => {
      const input = (item.snapshot as { input?: { key?: string; media?: string[] } } | null)?.input
      return input?.key === key && sameMediaKeys(input.media, mediaKeys)
    })
    .at(-1)
  if (!row) throw new AppError('invalid_state', 'There is nothing to undo.')
  return undoSnapshotChange(ctx, row, { reason, actor })
}

/** Alt / decorative / focal metadata patches (set_alt_text, set_media_focal_point). */
export const mediaMetaUndo: OperationUndo = {
  kind: 'snapshot',
  capture: captureMeta,
  restore: restoreMeta,
}

type CropSnap = {
  mediaId: string
  ratio: string
  breakpoint: 'all' | 'mobile' | 'desktop'
  prior: { x: number; y: number; width: number; height: number; approvedBy: string; approvedAt: string } | null
}

export const approveMediaCropUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const raw = input as { media_id: string; ratio: string; breakpoint?: 'all' | 'mobile' | 'desktop' }
    const mediaId = raw.media_id
    const ratio = raw.ratio
    const breakpoint = raw.breakpoint ?? 'all'
    liveRow(ctx, mediaId)
    const prior = ctx.db
      .select()
      .from(mediaCrops)
      .where(and(eq(mediaCrops.mediaId, mediaId), eq(mediaCrops.ratio, ratio), eq(mediaCrops.breakpoint, breakpoint)))
      .get()
    return {
      mediaId,
      ratio,
      breakpoint,
      prior: prior
        ? { x: prior.x, y: prior.y, width: prior.width, height: prior.height, approvedBy: prior.approvedBy, approvedAt: prior.approvedAt }
        : null,
    } satisfies CropSnap
  },
  restore: (ctx, snap, actor) => {
    const s = snap as CropSnap
    liveRow(ctx, s.mediaId)
    ctx.db.delete(mediaCrops).where(and(eq(mediaCrops.mediaId, s.mediaId), eq(mediaCrops.ratio, s.ratio), eq(mediaCrops.breakpoint, s.breakpoint))).run()
    if (!s.prior) return
    // Re-insert the prior crop without re-queueing renditions (undo restores the stored rectangle).
    ctx.db
      .insert(mediaCrops)
      .values({
        id: newId('crop', ctx.now().getTime()),
        siteId: ctx.siteId,
        mediaId: s.mediaId,
        ratio: s.ratio,
        breakpoint: s.breakpoint,
        x: s.prior.x,
        y: s.prior.y,
        width: s.prior.width,
        height: s.prior.height,
        approvedBy: s.prior.approvedBy,
        approvedAt: s.prior.approvedAt,
      })
      .run()
    void actor
  },
}

type UploadSnap = { createdIds: string[] }

function createdIdsFromUploadResult(result: unknown): string[] {
  if (!result || typeof result !== 'object') return []
  // import_kit_media returns the new library rows. A re-import leaves this empty.
  const created = (result as { created_ids?: unknown }).created_ids
  if (Array.isArray(created)) return created.filter((id): id is string => typeof id === 'string' && id.length > 0)
  const results = (result as { results?: Array<{ status?: string; duplicate?: boolean; media?: { media_id?: string; id?: string } }> }).results
  if (!Array.isArray(results)) return []
  const ids: string[] = []
  for (const item of results) {
    if (item.status !== 'done' || item.duplicate) continue
    const id = item.media?.media_id ?? item.media?.id
    if (id) ids.push(id)
  }
  return ids
}

/** Upload creates library rows; undo bins newly created (non-duplicate) items. */
export const uploadMediaUndo: OperationUndo = {
  kind: 'snapshot',
  capture: () => ({ createdIds: [] }) satisfies UploadSnap,
  after: (_ctx, _input, result) => ({ createdIds: createdIdsFromUploadResult(result) }) satisfies UploadSnap,
  restore: (ctx, snap, actor) => {
    const s = snap as UploadSnap
    for (const id of s.createdIds) {
      const row = ctx.db.select().from(media).where(and(eq(media.id, id), eq(media.siteId, ctx.siteId))).get()
      if (!row || row.deletedAt) continue
      try {
        binMedia(ctx, actor, id)
      } catch (e) {
        if (e instanceof AppError && e.code === 'invalid_state') {
          throw new AppError('conflict', `Cannot undo this upload: ${id} is on a live page.`, undefined, { conflicts: ['media'] })
        }
        throw e
      }
    }
  },
}

/** Soft-delete to the media bin; undo_change brings the item back (and undoing that undo bins again). */
export const deleteMediaUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = mediaIdOf(input)
    const row = ctx.db.select().from(media).where(and(eq(media.id, id), eq(media.siteId, ctx.siteId))).get()
    if (!row) throw notFound('That image')
    return { mediaId: id, wasDeleted: !!row.deletedAt }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as { mediaId: string; wasDeleted?: boolean }
    if (s.wasDeleted) binMedia(ctx, actor, s.mediaId)
    else restoreMediaFromBin(ctx, actor, s.mediaId)
  },
}
