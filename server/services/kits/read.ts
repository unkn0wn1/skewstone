// Read a kit as payloads for the existing write ops. This never writes.
// Pictures are returned as upload_media files. The caller uploads them, then asks again with the ids.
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
import { forbidden, notFound } from '../errors'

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

export interface KitFile {
  key: string
  filename: string
  alt: string
  credit: string
  data_base64?: string
  /** Percent for upload_media. */
  focal?: { x: number; y: number }
  /** Pixels, for the builder's focal patch. The same numbers a kit stores. */
  focal_px?: { x: number; y: number }
}

export function listSiteKits(actor: ActingAs): { kits: KitSummary[]; note: string } {
  assertCanRead(actor)
  return summariseKits(Object.values(SITE_KITS))
}

export async function getSiteKit(
  ctx: ServiceCtx,
  actor: ActingAs,
  input: { key: string; part: 'look' | 'pages'; page_key?: string; files?: boolean; media_ids?: Record<string, string>; embed_ids?: Record<string, string> },
): Promise<unknown> {
  assertCanRead(actor)
  const kit = Object.values(SITE_KITS).find((entry) => entry.key === input.key)
  if (!kit) throw notFound('That kit')
  const media = new Map(Object.entries(input.media_ids ?? {}))
  const embed = new Map(Object.entries(input.embed_ids ?? {}))
  const withFiles = input.files !== false
  if (input.part === 'look') {
    const look = kitLook(kit, media, ctx.now())
    const { mediaKeys, ...body } = look
    return { ...body, uploads: await uploadsFor(kit, mediaKeys, withFiles) }
  }
  const pages = kitPages(kit, media, embed, ctx.now(), input.page_key)
  if (!pages) throw notFound('That kit page')
  const { mediaKeys, ...body } = pages
  return { ...body, uploads: await uploadsFor(kit, mediaKeys, withFiles) }
}

function assertCanRead(actor: ActingAs): void {
  if (!can(actor, 'page.read')) throw forbidden('You may not read site kits.')
}

async function uploadsFor(kit: SiteKit, keys: string[], withFiles: boolean): Promise<KitFile[]> {
  const out: KitFile[] = []
  for (const key of keys) {
    const entry = kit.content.media.find((item) => item.key === key)
    if (!entry) continue
    const file: KitFile = { key: entry.key, filename: entry.filename, alt: entry.alt, credit: entry.credit }
    if (entry.focal) file.focal_px = { x: entry.focal.x, y: entry.focal.y }
    if (withFiles) {
      const data = await bytesFor(entry)
      file.data_base64 = data.toString('base64')
      if (entry.focal) {
        const meta = await sharp(data).rotate().metadata()
        const width = meta.width ?? 0
        const height = meta.height ?? 0
        if (width > 0 && height > 0) {
          file.focal = {
            x: clampPercent((entry.focal.x / width) * 100),
            y: clampPercent((entry.focal.y / height) * 100),
          }
        }
      }
    }
    out.push(file)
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
