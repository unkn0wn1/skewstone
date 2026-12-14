// Copy kit pictures into the site library. Same upload path as upload_media.
// A second call for the same site, kit and picture returns the existing id.
import { and, eq, isNull } from 'drizzle-orm'
import { media } from '../../db/schema'
import { can } from '../../../shared/roles'
import { audit } from '../audit'
import type { ActingAs, ServiceCtx } from '../context'
import { AppError, forbidden } from '../errors'
import { updateMedia, uploadMedia } from '../media'
import { mediaDir } from '../../utils/state'
import { kitByKey, kitPicture } from './read'

export function kitSourceOf(kitKey: string, pictureKey: string): string {
  return `kit:${kitKey}:${pictureKey}`
}

function focalPixels(row: { width: number | null; height: number | null }, focal: { x: number; y: number }) {
  if (!row.width || !row.height) return null
  return {
    focalX: Math.min(row.width, Math.round((row.width * focal.x) / 100)),
    focalY: Math.min(row.height, Math.round((row.height * focal.y) / 100)),
  }
}

function existingKitMedia(ctx: ServiceCtx, source: string) {
  return ctx.db
    .select()
    .from(media)
    .where(and(eq(media.siteId, ctx.siteId), eq(media.kitSource, source), isNull(media.deletedAt)))
    .get()
}

/**
 * Store the named kit pictures. Returns `{ media_ids: { '@key': id }, created_ids }`.
 * `created_ids` are the new rows; undo bins those, and a re-import leaves the list empty.
 */
export async function importKitMedia(
  ctx: ServiceCtx,
  actor: ActingAs,
  input: { key: string; media: string[]; reason: string },
  tokenId?: string | null,
): Promise<{ media_ids: Record<string, string>; created_ids: string[] }> {
  if (!can(actor, 'media.upload')) throw forbidden('You may not upload media.')
  const kit = kitByKey(input.key)
  const seen = new Set<string>()
  for (const [index, key] of input.media.entries()) {
    if (seen.has(key)) throw new AppError('validation_failed', `Picture "${key}" is listed twice.`, [{ path: `media.${index}`, message: 'Duplicate key.' }])
    seen.add(key)
    if (!kit.content.media.some((item) => item.key === key)) {
      throw new AppError('validation_failed', `That kit has no picture called "${key}".`, [{ path: `media.${index}`, message: 'Unknown picture.' }])
    }
  }

  const media_ids: Record<string, string> = {}
  const created_ids: string[] = []
  for (const key of input.media) {
    const source = kitSourceOf(kit.key, key)
    const already = existingKitMedia(ctx, source)
    if (already) {
      media_ids[`@${key}`] = already.id
      continue
    }
    const picture = await kitPicture(kit, key)
    const up = await uploadMedia(ctx, actor, { filename: picture.filename, data: picture.data, mediaDir: mediaDir(ctx) })
    let row = up.media
    if (!row.kitSource) {
      try {
        ctx.db.update(media).set({ kitSource: source }).where(and(eq(media.id, row.id), isNull(media.kitSource))).run()
        row = { ...row, kitSource: source }
      } catch (error) {
        const winner = existingKitMedia(ctx, source)
        if (!winner) throw error
        if (!up.duplicate) created_ids.push(row.id)
        media_ids[`@${key}`] = winner.id
        continue
      }
    }
    const storedFile = row.kind === 'video' || row.kind === 'document' || row.kind === 'font'
    const needsAlt = !up.duplicate || (!row.alt && !row.decorative)
    if (needsAlt && !storedFile && picture.alt) row = updateMedia(ctx, actor, row.id, { alt: picture.alt })
    const focal = picture.focal && !storedFile ? focalPixels(row, picture.focal) : null
    if (focal) row = updateMedia(ctx, actor, row.id, focal)
    if (!up.duplicate) created_ids.push(row.id)
    audit(ctx, actor, 'agent.media.uploaded', { type: 'media', id: row.id }, { ...(tokenId ? { tokenId } : {}), duplicate: up.duplicate, bytes: picture.bytes, kit: kit.key, picture: key, reason: input.reason })
    media_ids[`@${key}`] = row.id
  }
  return { media_ids, created_ids }
}
