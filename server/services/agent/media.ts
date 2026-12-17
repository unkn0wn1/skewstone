// Media for agents (phase 5): list the library, import a photo from an address, set alt text.
//
// Decided 21 Nov 2026 (Spencer): the media library is open to any token with draft access. No rule or approval is
// needed, because a photo is only on the live site once a published page uses it, and that page goes through the
// normal change rules. Every import and alt-text edit is audited against the token.
//
// Imports are asynchronous: import_media checks the address and queues a job, and returns an import id straight away.
// The agent then calls get_media_import until it says "done" (with the media id) or "failed" (with the reason).
// The job fetches with the same guard as agent alerts (public https only, every redirect hop checked, resolved
// addresses checked before connecting), caps the download at the media size limit, and hands the bytes to the normal
// upload path, which detects the type from the file itself, strips metadata and makes renditions.
import { and, eq, inArray, sql } from 'drizzle-orm'
import { jobs, media, users } from '../../db/schema'
import { installOf } from '../install-db'
import { decideTokenExpiry } from './token-expiry'
import { tokenById } from './token-store'
import { audit } from '../audit'
import { inTx, type ActingAs, type ServiceCtx } from '../context'
import { AppError, forbidden, notFound } from '../errors'
import { enqueueJob, getJob, type JobHandler } from '../jobs'
import { can } from '../../../shared/roles'
import { mediaPublicPath } from '../../../shared/media-files'
import { getMedia, listMedia, MEDIA_MAX_BYTES, MediaWriteAborted, updateMedia, uploadMedia, type MediaRow } from '../media'
import { BlockedDestination, checkPublicUrl, defaultResolver, followSafely, readCapped, type Resolver } from '../net-guard'
import type { SignedInAgent } from './tokens'
import { actorFor } from '../multisite/principal'
import { mediaDirOf } from '../multisite/site-paths'

/** Most imports one token may have waiting or running at once. */
export const MAX_PENDING_IMPORTS = 50

const allowHttpEnv = () => process.env.SITEBUILDER_AGENT_MEDIA_ALLOW_HTTP === '1'

/** Shown by get_media_import when undo stops an import before a photo is stored. */
export const IMPORT_CANCELLED = 'The import was cancelled. The photo was not added to the library.'

interface ImportPayload {
  tokenId: string
  url: string
  alt: string | null
  decorative: boolean
  filename: string | null
  focal?: FocalPercent | null
  /** Set by undo while the job is still running, so the handler does not write. */
  cancelled?: boolean
}

export interface ImportPrior {
  alt: string | null
  decorative: boolean
  focalX: number | null
  focalY: number | null
}

export interface ImportJobResult {
  mediaId?: string
  duplicate?: boolean
  prior?: ImportPrior
  failed?: string
  skipped?: string
  cancelled?: boolean
}

export interface FocalPercent {
  x: number
  y: number
}

function mediaView(row: typeof media.$inferSelect) {
  return {
    media_id: row.id,
    filename: row.filename,
    kind: row.kind,
    alt: row.alt,
    decorative: row.decorative,
    width: row.width,
    height: row.height,
    status: row.status,
    created_at: row.createdAt,
    focal: row.width && row.height && row.focalX != null && row.focalY != null ? { x: Math.round((row.focalX / row.width) * 1000) / 10, y: Math.round((row.focalY / row.height) * 1000) / 10 } : null,
    use_in_props:
      row.kind === 'document' || row.kind === 'font'
        ? { href: mediaPublicPath(row.id, row.mime) ?? `/media/${row.id}` }
        : row.kind === 'video'
          ? { media: row.id }
          : { media: row.id, alt: row.alt ?? '' },
  }
}

/** Percent from the top-left to stored pixels. Null clears the focal point (back to the centre). */
function focalPixels(row: { width: number | null; height: number | null }, focal: FocalPercent | null) {
  if (focal === null) return { focalX: null, focalY: null }
  if (!row.width || !row.height) throw new AppError('validation_failed', 'This file has no size yet, so it cannot have a focal point. Try again once it has finished processing.', [{ path: 'focal', message: 'No size.' }])
  return { focalX: Math.min(row.width, Math.round((row.width * focal.x) / 100)), focalY: Math.min(row.height, Math.round((row.height * focal.y) / 100)) }
}

export function listMediaFor(
  ctx: ServiceCtx,
  actor: ActingAs | null,
  input: { search?: string; kind?: 'image' | 'video' | 'document' | 'font'; deleted?: boolean; page: number; page_size: number },
) {
  if (input.deleted) {
    if (!actor || !can(actor, 'media.delete')) throw forbidden('You may not see the media bin.')
  }
  const r = listMedia(ctx, {
    search: input.search,
    kind: input.kind,
    deleted: input.deleted,
    page: input.page,
    pageSize: input.page_size,
  })
  return {
    media: r.items.map(mediaView),
    page: r.page,
    page_size: r.pageSize,
    total: r.total,
    deleted: !!input.deleted,
    note: input.deleted
      ? 'These items are in the media bin. Undo the delete_media change to bring one back.'
      : 'To put a photo in a section, use { media } when it already has alt text or is decorative. Otherwise set_alt_text first, or copy use_in_props. A photo with neither blocks publishing.',
  }
}

function pendingImports(ctx: ServiceCtx, tokenId: string): number {
  return (
    ctx.db
      .select({ n: sql<number>`count(*)` })
      .from(jobs)
      .where(and(eq(jobs.siteId, ctx.siteId), eq(jobs.kind, 'agent_media_import'), inArray(jobs.state, ['queued', 'running']), sql`json_extract(${jobs.payload}, '$.tokenId') = ${tokenId}`))
      .get()?.n ?? 0
  )
}

interface ImportItem {
  url: string
  alt?: string
  decorative?: boolean
  filename?: string
  focal?: FocalPercent
}

export function importMediaFor(ctx: ServiceCtx, actor: ActingAs, tokenId: string | null, input: Partial<ImportItem> & { items?: ImportItem[]; reason: string }) {
  if (!tokenId) throw new AppError('internal', 'import_media requires a token.')
  const many = input.items
  const items: ImportItem[] = many ?? [{ url: input.url!, alt: input.alt, decorative: input.decorative, filename: input.filename, focal: input.focal }]
  // Check every item before queueing any, so a bad one queues nothing.
  const checked = items.map((item) => {
    const url = checkPublicUrl(item.url, { allowHttp: allowHttpEnv(), example: 'https://example.org/photos/dog.jpg' })
    return { ...item, url }
  })
  const pending = pendingImports(ctx, tokenId)
  if (pending + checked.length > MAX_PENDING_IMPORTS) throw new AppError('rate_limited', `This token can have ${MAX_PENDING_IMPORTS} imports waiting and already has ${pending}. Wait for them with get_media_import, then try again.`)
  const queued = checked.map((item) => {
    const payload: ImportPayload = { tokenId, url: item.url, alt: item.decorative ? null : (item.alt ?? null), decorative: !!item.decorative, filename: item.filename ?? null, focal: item.focal ?? null }
    const jobId = enqueueJob(ctx, 'agent_media_import', payload as unknown as Record<string, unknown>, { maxAttempts: 2, createdBy: actor.id })
    audit(ctx, actor, 'agent.media.import_queued', { type: 'job', id: jobId }, { tokenId, host: new URL(item.url).host, reason: input.reason })
    return { url: item.url, import_id: jobId }
  })
  if (many) return { imports: queued, status: 'queued', next_steps: ['Call get_media_import for each import_id in a few seconds. When one says "done" it gives the media_id to use.'] }
  const jobId = queued[0]!.import_id
  return {
    import_id: jobId,
    status: 'queued',
    next_steps: [`Call get_media_import with import_id "${jobId}" in a few seconds. When it says "done" it gives the media_id to use.`],
  }
}

function importView(ctx: ServiceCtx, job: NonNullable<ReturnType<typeof getJob>>, payload: ImportPayload) {
  const result = (job.result ?? {}) as ImportJobResult
  const base = { import_id: job.id, url: payload.url }
  if ((payload.cancelled || result.cancelled) && !result.mediaId) return { ...base, status: 'cancelled', error: IMPORT_CANCELLED, next_steps: ['Nothing was imported.'] }
  if (job.state === 'queued' || job.state === 'running') return { ...base, status: job.attempts > 0 ? 'retrying' : job.state, last_error: job.lastError, next_steps: ['Wait a few seconds and call get_media_import again.'] }
  if (job.state === 'failed') return { ...base, status: 'failed', error: job.lastError ?? 'The import failed.', next_steps: ['Tell the person the photo could not be fetched and why. They can upload it in the builder instead.'] }
  if (result.failed || result.skipped) return { ...base, status: 'failed', error: result.failed ?? result.skipped, next_steps: ['Tell the person the photo could not be imported and why. Do not retry the same address.'] }
  const row = ctx.db.select().from(media).where(eq(media.id, result.mediaId ?? '')).get()
  if (!row || row.deletedAt) return { ...base, status: 'failed', error: 'The photo was imported but has since been removed from the library.' }
  return { ...base, status: 'done', duplicate: !!result.duplicate, media: mediaView(row), next_steps: ['Use { media } in a section when the photo already has alt text or is decorative. Otherwise copy media.use_in_props, or set_alt_text first. The photo is not live until a published page uses it.'] }
}

export function getMediaImportFor(ctx: ServiceCtx, agent: SignedInAgent, input: { import_id: string }) {
  const job = getJob(ctx, input.import_id)
  const payload = job?.payload as unknown as ImportPayload | undefined
  if (!job || job.kind !== 'agent_media_import' || payload?.tokenId !== agent.token.id) throw notFound('That import')
  return importView(ctx, job, payload)
}

export function writeAltText(ctx: ServiceCtx, actor: ActingAs, tokenId: string | null, input: { media_id: string; alt?: string; decorative?: boolean; reason: string }) {
  if (!input.decorative && !input.alt) throw new AppError('validation_failed', 'Give alt text, or set decorative: true.', [{ path: 'alt', message: 'Required unless decorative.' }])
  const current = getMedia(ctx, input.media_id).media
  const before = { alt: current.alt, decorative: current.decorative }
  const row = updateMedia(ctx, actor, input.media_id, input.decorative ? { decorative: true, alt: null } : { decorative: false, alt: input.alt! })
  audit(ctx, actor, 'agent.media.alt_set', { type: 'media', id: row.id }, { tokenId, before, reason: input.reason })
  return { media: mediaView(row), note: 'Alt text is shared: every page that uses this photo now shows the new text, including live pages after their next publish.' }
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/** Upload files sent in the call itself (base64), up to 20 per call. Same path as the builder's upload: type sniffed from the bytes, metadata stripped, renditions queued. */
export async function uploadMediaFor(
  ctx: ServiceCtx,
  actor: ActingAs,
  tokenId: string | null,
  input: { files: { filename: string; data_base64: string; alt?: string; decorative?: boolean; focal?: FocalPercent }[]; reason: string },
) {
  const folder = mediaDirOf(ctx)
  const decoded = input.files.map((file, index) => {
    const clean = file.data_base64.replace(/\s+/g, '')
    if (!BASE64.test(clean) || clean.length % 4 === 1) throw new AppError('validation_failed', `File ${index + 1} (${file.filename}) is not valid base64. Send the raw bytes base64 encoded, without a data: prefix. Nothing was uploaded.`, [{ path: `files.${index}.data_base64`, message: 'Not base64.' }])
    return Buffer.from(clean, 'base64')
  })
  const results = []
  for (const [index, file] of input.files.entries()) {
    try {
      const up = await uploadMedia(ctx, actor, { filename: file.filename, data: decoded[index]!, mediaDir: folder })
      let row = up.media
      const storedFile = row.kind === 'video' || row.kind === 'document' || row.kind === 'font'
      const needsAlt = !up.duplicate || (!row.alt && !row.decorative)
      if (needsAlt && !storedFile) row = updateMedia(ctx, actor, row.id, file.decorative ? { decorative: true, alt: null } : { alt: file.alt ?? null })
      if (file.focal && !storedFile) row = updateMedia(ctx, actor, row.id, focalPixels(row, file.focal))
      audit(ctx, actor, 'agent.media.uploaded', { type: 'media', id: row.id }, { tokenId, duplicate: up.duplicate, bytes: decoded[index]!.length, reason: input.reason })
      results.push({ filename: file.filename, status: 'done' as const, duplicate: up.duplicate, media: mediaView(row) })
    } catch (e) {
      if (!(e instanceof AppError)) throw e
      results.push({ filename: file.filename, status: 'failed' as const, error: e.message })
    }
  }
  return {
    uploaded: results.filter((r) => r.status === 'done').length,
    failed: results.filter((r) => r.status === 'failed').length,
    results,
    next_steps: ['Use { media } in a section when the photo already has alt text or is decorative. Otherwise copy media.use_in_props, or set_alt_text first. A photo with neither blocks publishing. A photo is not live until a published page uses it. Renditions are made in the background; the page can use the photo straight away.'],
  }
}

export function writeFocalPoint(ctx: ServiceCtx, actor: ActingAs, tokenId: string | null, input: { media_id: string; focal: FocalPercent | null; reason: string }) {
  const current = getMedia(ctx, input.media_id).media
  if (current.kind === 'video') throw new AppError('validation_failed', 'A focal point is for photos. This is a video.', [{ path: 'media_id', message: 'Video.' }])
  if (current.kind === 'document' || current.kind === 'font') throw new AppError('validation_failed', 'A focal point is for photos.', [{ path: 'media_id', message: 'Not a photo.' }])
  const before = ctx.db.select({ focalX: media.focalX, focalY: media.focalY }).from(media).where(eq(media.id, input.media_id)).get()
  const row = updateMedia(ctx, actor, input.media_id, focalPixels(current, input.focal))
  audit(ctx, actor, 'agent.media.focal_set', { type: 'media', id: row.id }, { tokenId, before, reason: input.reason })
  return { media: mediaView(row), note: 'The focal point is shared: every page that shows this photo keeps that point in view when the photo is cropped to fit. Live pages pick it up on their next publish.' }
}

// ---------------------------------------------------------------------------------------------------------------------
// The job

export interface MediaImportDeps {
  fetch?: typeof fetch
  resolve?: Resolver
  /** Tests only: allow private and http addresses. */
  allowPrivate?: boolean
}

function filenameFrom(url: string, given: string | null): string {
  if (given) return given
  const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '')
  return last.slice(0, 120) || 'imported-photo'
}

/** A directory the caller passed (tests), or the context's own media folder. */
function importFolder(ctx: Pick<ServiceCtx, 'paths'>, given: string | (() => string) | undefined): string {
  if (typeof given === 'function') return given()
  if (typeof given === 'string') return given
  return mediaDirOf(ctx)
}

function priorOf(row: Pick<MediaRow, 'alt' | 'decorative' | 'focalX' | 'focalY'>): ImportPrior {
  return { alt: row.alt, decorative: row.decorative, focalX: row.focalX, focalY: row.focalY }
}

/**
 * Alt or decorative is applied only when the call sent one. A reused photo that already has alt text or is
 * decorative keeps it, as before. Focal is applied only when sent.
 */
function applyImportMeta(ctx: ServiceCtx, actor: ActingAs, row: Pick<MediaRow, 'id' | 'width' | 'height' | 'alt' | 'decorative'>, duplicate: boolean, p: ImportPayload) {
  const maySetAlt = !duplicate || (!row.alt && !row.decorative)
  if (maySetAlt && p.decorative) updateMedia(ctx, actor, row.id, { decorative: true, alt: null })
  else if (maySetAlt && p.alt) updateMedia(ctx, actor, row.id, { alt: p.alt })
  if (p.focal) updateMedia(ctx, actor, row.id, focalPixels(row, p.focal))
}

/** Record the row's alt, decorative and focal, then change them. The record is written first. */
function stampImport(ctx: ServiceCtx, jobId: string, row: MediaRow, duplicate: boolean, p: ImportPayload, actor: ActingAs): ImportJobResult {
  const result: ImportJobResult = { mediaId: row.id, duplicate, prior: priorOf(row) }
  ctx.db.update(jobs).set({ result: result as Record<string, unknown> }).where(eq(jobs.id, jobId)).run()
  applyImportMeta(ctx, actor, row, duplicate, p)
  return result
}

function importWasCancelled(ctx: ServiceCtx, jobId: string): boolean {
  const fresh = getJob(ctx, jobId)
  return !fresh || (fresh.payload as unknown as ImportPayload).cancelled === true
}

function photoKind(kind: string): boolean {
  return kind === 'image' || kind === 'svg'
}

type ImportWho = { actor: ActingAs; tokenId: string }

function importOwner(ctx: ServiceCtx, tokenId: string): ImportWho | { skipped: string } {
  const tok = tokenById(installOf(ctx), tokenId)
  if (!tok || tok.status !== 'active' || decideTokenExpiry(ctx.now(), tok.expiresAt).expired) return { skipped: 'The token is no longer active, so the import was cancelled.' }
  const owner = ctx.db.select().from(users).where(eq(users.id, tok.ownerUserId)).get()
  if (!owner || owner.status !== 'active') return { skipped: 'The token owner is no longer active, so the import was cancelled.' }
  const ownerActor = actorFor(ctx, owner.id)
  if (!ownerActor) return { skipped: 'The token owner no longer has access to this site, so the import was cancelled.' }
  return { actor: { ...ownerActor, agent: { tokenId: tok.id, tokenName: tok.name } }, tokenId: tok.id }
}

function responseFailure(res: Response): string | null {
  if (res.status === 404 || res.status === 403 || res.status === 401 || res.status === 410) return `The address answered ${res.status}. Check it opens in a browser without signing in.`
  if (!res.ok) return ''
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
  if (type && !type.startsWith('image/') && type !== 'application/octet-stream') return `That address is not a photo (it is ${type}). Give the address of the image file itself, not the page it is on.`
  return null
}

async function fetchImport(p: ImportPayload, deps: MediaImportDeps): Promise<{ failed: string } | { data: Buffer; finalUrl: string }> {
  const allowPrivate = deps.allowPrivate ?? allowHttpEnv()
  let fetched: Awaited<ReturnType<typeof followSafely>>
  try {
    fetched = await followSafely(p.url, { fetch: deps.fetch ?? fetch, resolve: deps.resolve ?? defaultResolver, allowPrivate, headers: { accept: 'image/avif,image/webp,image/png,image/jpeg,image/svg+xml;q=0.8', 'user-agent': 'sitebuilder-media-import/1' } })
  } catch (e) {
    // A blocked or invalid destination will not get better by retrying. Network errors are retried by the queue.
    if (e instanceof BlockedDestination || e instanceof AppError) return { failed: e.message }
    throw e
  }
  const failure = responseFailure(fetched.res)
  if (failure === '') throw new Error(`The address answered ${fetched.res.status}.`)
  if (failure) return { failed: failure }
  try {
    return { data: await readCapped(fetched.res, MEDIA_MAX_BYTES), finalUrl: fetched.finalUrl }
  } catch (e) {
    return { failed: (e as Error).message }
  }
}

async function saveImport(ctx: ServiceCtx, jobId: string, p: ImportPayload, who: ImportWho, body: { data: Buffer; finalUrl: string }, mediaDir?: string | (() => string)): Promise<ImportJobResult> {
  const dir = importFolder(ctx, mediaDir)
  let stamped: ImportJobResult | null = null
  const up = await uploadMedia(ctx, who.actor, {
    filename: filenameFrom(body.finalUrl, p.filename),
    data: body.data,
    mediaDir: dir,
    hooks: {
      // Re-read in the same transaction as the insert, so a cancel that landed during the fetch wins.
      beforeWrite: () => {
        if (importWasCancelled(ctx, jobId)) throw new MediaWriteAborted()
      },
      afterWrite: (row) => {
        if (!photoKind(row.kind)) return
        stamped = stampImport(ctx, jobId, row, false, p, who.actor)
      },
    },
  })
  if (up.media.kind === 'video') return { failed: 'That address is a video. Only photos can be imported by address.' }
  if (up.media.kind === 'document' || up.media.kind === 'font') return { failed: 'That address is not a photo. Only photos can be imported by address.' }
  const stored = up.duplicate ? stampDuplicate(ctx, jobId, up.media, p, who.actor) : stamped ?? { mediaId: up.media.id, duplicate: false, prior: priorOf(up.media) }
  if (stored.cancelled) return stored
  audit(ctx, who.actor, 'agent.media.imported', { type: 'media', id: stored.mediaId ?? up.media.id }, { tokenId: who.tokenId, host: new URL(body.finalUrl).host, duplicate: up.duplicate })
  return stored
}

function stampDuplicate(ctx: ServiceCtx, jobId: string, row: MediaRow, p: ImportPayload, actor: ActingAs): ImportJobResult {
  return inTx(ctx, () => {
    if (importWasCancelled(ctx, jobId)) return { cancelled: true }
    return stampImport(ctx, jobId, row, true, p, actor)
  })
}

function asImportFailure(error: unknown): ImportJobResult | null {
  if (error instanceof MediaWriteAborted) return { cancelled: true }
  if (error instanceof AppError) return { failed: error.message }
  return null
}

export function createMediaImportHandler(mediaDir?: string | (() => string), deps: MediaImportDeps = {}): JobHandler {
  return {
    async run(ctx, job) {
      const done = (value: object): Record<string, unknown> => value as Record<string, unknown>
      if (importWasCancelled(ctx, job.id)) return done({ cancelled: true })
      const p = job.payload as unknown as ImportPayload
      const who = importOwner(ctx, p.tokenId)
      if ('skipped' in who) return done(who)
      try {
        const body = await fetchImport(p, deps)
        if ('failed' in body) return done(body)
        return done(await saveImport(ctx, job.id, p, who, body, mediaDir))
      } catch (error) {
        const failed = asImportFailure(error)
        if (failed) return done(failed)
        throw error
      }
    },
  }
}
