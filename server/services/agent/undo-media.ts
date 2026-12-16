// Snapshot capture/restore for media metadata / upload / soft-delete (ADR 0029).
// Delete bins the row; undo_change restores it (no separate restore op).
import { and, eq } from 'drizzle-orm'
import { newId } from '../../../shared/ids'
import { changes, jobs, media, mediaCrops } from '../../db/schema'
import { iso, type ActingAs, type ServiceCtx } from '../context'
import { AppError, notFound } from '../errors'
import { getJob } from '../jobs'
import { binMedia, restoreMediaFromBin, updateMedia, type MediaRow } from '../media'
import { IMPORT_CANCELLED, type ImportJobResult } from './media'
import { undoSnapshotChange } from './snapshot-changes'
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

function wroteImport(result: ImportJobResult): boolean {
  return !!result.mediaId && !result.failed && !result.skipped && !result.cancelled
}

/** Undo one import_media call: each queued job is cancelled, each finished write is reversed. */
export function undoImportJobs(ctx: ServiceCtx, actor: ActingAs, jobIds: readonly string[]) {
  for (const id of jobIds) undoOneImport(ctx, actor, id)
}

function undoOneImport(ctx: ServiceCtx, actor: ActingAs, id: string) {
  const job = getJob(ctx, id)
  if (!job || job.kind !== 'agent_media_import') return
  if (cancelQueuedImport(ctx, job)) return
  const fresh = getJob(ctx, id)
  if (!fresh) return
  const result = (fresh.result ?? {}) as ImportJobResult
  if (wroteImport(result)) {
    reverseImportWrite(ctx, actor, result)
    return
  }
  if (fresh.state !== 'running') return
  ctx.db
    .update(jobs)
    .set({ payload: { ...(fresh.payload as Record<string, unknown>), cancelled: true } })
    .where(and(eq(jobs.id, id), eq(jobs.siteId, ctx.siteId), eq(jobs.state, 'running')))
    .run()
  const written = (getJob(ctx, id)?.result ?? {}) as ImportJobResult
  if (wroteImport(written)) reverseImportWrite(ctx, actor, written)
}

function cancelQueuedImport(ctx: ServiceCtx, job: NonNullable<ReturnType<typeof getJob>>): boolean {
  if (job.state !== 'queued') return false
  const cancelled = ctx.db
    .update(jobs)
    .set({
      state: 'failed',
      lastError: IMPORT_CANCELLED,
      payload: { ...(job.payload as Record<string, unknown>), cancelled: true },
      leaseUntil: null,
      finishedAt: iso(ctx),
    })
    .where(and(eq(jobs.id, job.id), eq(jobs.siteId, ctx.siteId), eq(jobs.state, 'queued')))
    .returning()
    .get()
  return !!cancelled
}

function reverseImportWrite(ctx: ServiceCtx, actor: ActingAs, result: ImportJobResult) {
  const id = result.mediaId
  if (!id) return
  const row = ctx.db.select().from(media).where(and(eq(media.id, id), eq(media.siteId, ctx.siteId))).get()
  if (!row || row.deletedAt) return
  if (!result.duplicate) {
    binImportedRow(ctx, actor, id)
    return
  }
  const prior = result.prior
  if (!prior) return
  updateMedia(ctx, actor, id, { alt: prior.alt, decorative: prior.decorative, focalX: prior.focalX, focalY: prior.focalY })
}

function binImportedRow(ctx: ServiceCtx, actor: ActingAs, id: string) {
  try {
    binMedia(ctx, actor, id)
  } catch (e) {
    if (e instanceof AppError && e.code === 'invalid_state') {
      throw new AppError('conflict', `Cannot undo this import: ${id} is on a live page.`, undefined, { conflicts: ['media'] })
    }
    throw e
  }
}

type ImportCall = {
  url?: string
  alt?: string
  decorative?: boolean
  filename?: string
  focal?: { x: number; y: number }
  items?: { url: string; alt?: string; decorative?: boolean; filename?: string; focal?: { x: number; y: number } }[]
  reason?: string
}

function sameFocal(left: { x: number; y: number } | undefined, right: { x: number; y: number } | undefined): boolean {
  return left?.x === right?.x && left?.y === right?.y
}

function sameImportItem(
  left: { url: string; alt?: string; decorative?: boolean; filename?: string; focal?: { x: number; y: number } },
  right: { url: string; alt?: string; decorative?: boolean; filename?: string; focal?: { x: number; y: number } },
): boolean {
  return left.url === right.url && left.alt === right.alt && left.decorative === right.decorative && left.filename === right.filename && sameFocal(left.focal, right.focal)
}

function sameImportCall(stored: unknown, input: ImportCall): boolean {
  const row = (stored ?? {}) as ImportCall
  const items = row.items
  const wanted = input.items
  const sameItems = !items && !wanted ? true : !!items && !!wanted && items.length === wanted.length && items.every((item, index) => sameImportItem(item, wanted[index]!))
  return row.url === input.url && row.alt === input.alt && row.decorative === input.decorative && row.filename === input.filename && sameFocal(row.focal, input.focal) && row.reason === input.reason && sameItems
}

function jobIdsFromImportResult(result: unknown): string[] {
  if (!result || typeof result !== 'object') return []
  const one = (result as { import_id?: unknown }).import_id
  if (typeof one === 'string' && one.length > 0) return [one]
  const many = (result as { imports?: { import_id?: unknown }[] }).imports
  if (!Array.isArray(many)) return []
  return many.flatMap((item) => (typeof item.import_id === 'string' && item.import_id.length > 0 ? [item.import_id] : []))
}

export function undoRecordedImport(ctx: ServiceCtx, actor: ActingAs, input: ImportCall) {
  const row = ctx.db
    .select()
    .from(changes)
    .where(and(eq(changes.siteId, ctx.siteId), eq(changes.kind, 'snapshot'), eq(changes.status, 'published'), eq(changes.title, 'import_media')))
    .all()
    .filter((item) => sameImportCall((item.snapshot as { input?: unknown } | null)?.input, input))
    .at(-1)
  if (!row) throw new AppError('invalid_state', 'There is nothing to undo.')
  return undoSnapshotChange(ctx, row, { reason: input.reason ?? 'Undo import_media.', actor })
}

type ImportSnap = { jobIds: string[] }

/** Queuing a job is not site data. The snapshot stores the job ids this call queued, and undo reverses each one. */
export const importMediaUndo: OperationUndo = {
  kind: 'snapshot',
  capture: () => ({ jobIds: [] }) satisfies ImportSnap,
  after: (_ctx, _input, result) => ({ jobIds: jobIdsFromImportResult(result) }) satisfies ImportSnap,
  restore: (ctx, snap, actor) => {
    undoImportJobs(ctx, actor, (snap as ImportSnap).jobIds ?? [])
  },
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
