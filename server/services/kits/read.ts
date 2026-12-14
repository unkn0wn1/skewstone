// Read a kit as payloads for the existing write ops. This never writes.
// Pictures are a manifest only. import_kit_media reads the bytes and stores them.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { can } from '../../../shared/roles'
import { SITE_KITS } from '../../../shared/kits'
import { kitLook, kitPages, listSiteKits as summariseKits, type KitSummary } from '../../../shared/kits/payload'
import type { SiteKit } from '../../../shared/kits/schema'
import { artworkSvg } from '../kit-artwork'
import type { ActingAs, ServiceCtx } from '../context'
import { AppError, forbidden, notFound } from '../errors'

const SOURCE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')

/** Kit files live in the checkout (`scripts/demo-media`). The built server is bundled, so the source-relative path is not enough. */
function kitFile(rel: string): string {
  const fromBundle = dirname(fileURLToPath(import.meta.url))
  const candidates = [join(process.cwd(), rel), join(SOURCE_ROOT, rel)]
  let dir = fromBundle
  for (let i = 0; i < 6; i++) {
    candidates.push(join(dir, rel))
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  const found = candidates.find((path) => existsSync(path))
  if (!found) throw new Error(`Missing kit picture ${rel}.`)
  return found
}

/** What get_site_kit says about a picture. The bytes stay on the server. */
export interface KitManifestEntry {
  key: string
  filename: string
  alt: string
  credit: string
  /** Decoded size of the file import_kit_media will store. */
  bytes: number
  /** Percent from the top-left, or null when the kit names no focal point. */
  focal: { x: number; y: number } | null
}

export interface KitPicture extends KitManifestEntry {
  data: Buffer
}

const pictures = new Map<string, KitPicture>()

export function listSiteKits(actor: ActingAs): { kits: KitSummary[]; note: string } {
  assertCanRead(actor)
  return summariseKits(Object.values(SITE_KITS))
}

export async function getSiteKit(
  ctx: ServiceCtx,
  actor: ActingAs,
  input: { key: string; part: 'look' | 'pages'; page_key?: string; media_ids?: Record<string, string>; embed_ids?: Record<string, string> },
): Promise<unknown> {
  assertCanRead(actor)
  const kit = kitByKey(input.key)
  const media = mediaMap(input.media_ids)
  const embed = new Map(Object.entries(input.embed_ids ?? {}))
  if (input.part === 'look') {
    const look = kitLook(kit, media, ctx.now())
    const { mediaKeys, ...body } = look
    return { ...body, uploads: await manifestFor(kit, mediaKeys) }
  }
  const pages = kitPages(kit, media, embed, ctx.now(), input.page_key)
  if (!pages) throw notFound('That kit page')
  const { mediaKeys, ...body } = pages
  return { ...body, uploads: await manifestFor(kit, mediaKeys) }
}

export function kitByKey(key: string): SiteKit {
  const kit = Object.values(SITE_KITS).find((entry) => entry.key === key)
  if (!kit) throw notFound('That kit')
  return kit
}

/** `@logo` and `logo` are the same picture. */
export function mediaMap(ids: Record<string, string> | undefined): Map<string, string> {
  const map = new Map<string, string>()
  for (const [key, id] of Object.entries(ids ?? {})) map.set(key.replace(/^@/, ''), id)
  return map
}

/** The file import_kit_media stores. Cached: a kit picture does not change while the process runs. */
export async function kitPicture(kit: SiteKit, key: string): Promise<KitPicture> {
  const cacheKey = `${kit.key}:${key}`
  const hit = pictures.get(cacheKey)
  if (hit) return hit
  const entry = kit.content.media.find((item) => item.key === key)
  if (!entry) throw new AppError('validation_failed', `That kit has no picture called "${key}".`, [{ path: 'media', message: 'Unknown picture.' }])
  const data = await bytesFor(entry)
  let focal: { x: number; y: number } | null = null
  if (entry.focal) {
    const meta = await sharp(data).rotate().metadata()
    const width = meta.width ?? 0
    const height = meta.height ?? 0
    if (width > 0 && height > 0) {
      focal = { x: clampPercent((entry.focal.x / width) * 100), y: clampPercent((entry.focal.y / height) * 100) }
    }
  }
  const picture: KitPicture = { key: entry.key, filename: entry.filename, alt: entry.alt, credit: entry.credit, bytes: data.length, focal, data }
  pictures.set(cacheKey, picture)
  return picture
}

function assertCanRead(actor: ActingAs): void {
  if (!can(actor, 'page.read')) throw forbidden('You may not read site kits.')
}

async function manifestFor(kit: SiteKit, keys: string[]): Promise<KitManifestEntry[]> {
  const out: KitManifestEntry[] = []
  for (const key of keys) {
    if (!kit.content.media.some((item) => item.key === key)) continue
    const picture = await kitPicture(kit, key)
    out.push({ key: picture.key, filename: picture.filename, alt: picture.alt, credit: picture.credit, bytes: picture.bytes, focal: picture.focal })
  }
  return out
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10))
}

async function bytesFor(entry: SiteKit['content']['media'][number]): Promise<Buffer> {
  if (entry.file) {
    return readFileSync(kitFile(entry.file))
  }
  if (entry.artwork) {
    const svg = artworkSvg(entry.artwork.palette, entry.artwork.seed, entry.artwork.width, entry.artwork.height)
    return sharp(Buffer.from(svg)).webp({ quality: 82 }).toBuffer()
  }
  return sharp(Buffer.from(entry.svg ?? '')).png().toBuffer()
}
