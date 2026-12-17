// Schematic preview images are gone. This photographs the HTML renderPageHtml already returns.
// See ADR 0018, 17 December 2026.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { and, eq, isNull } from 'drizzle-orm'
import sharp from 'sharp'
import { emptyPageDoc } from '../../shared/page'
import { pages, templates } from '../db/schema'
import type { ServiceCtx } from './context'
import { getOrCreateBrand, readBrandDoc } from './brand'
import { previewMediaPrefix, renderDraftPreview, type ChangePreviewOverlay } from './draft-preview'
import { AppError } from './errors'
import { shootPreview, type PreviewCameraScope } from './preview-camera'
import { mediaDirOf } from './multisite/site-paths'
import { getPage } from './pages'
import { getTemplateRules } from './templates'

export const PREVIEW_DEVICES = { mobile: 390, tablet: 768, desktop: 1280 } as const
export type PreviewDevice = keyof typeof PREVIEW_DEVICES

const DEFAULT_WIDTHS = [PREVIEW_DEVICES.desktop, PREVIEW_DEVICES.mobile] as const
const MIN_WIDTH = 320
const MAX_WIDTH = 1920
const MAX_SHOTS = 3

export interface PreviewImage {
  width: number
  height: number
  mime: 'image/webp'
  bytes: number
  /** The WebP, so the caller can see the page. A file path is not enough: the agent is not on this machine. */
  data: string
  path?: string
}

export interface PreviewResult {
  kind: 'render'
  note: string
  images: PreviewImage[]
}

export function parsePreviewWidths(args: Record<string, unknown>): number[] {
  const widths: number[] = []
  if (typeof args.device === 'string' && args.device in PREVIEW_DEVICES) {
    widths.push(PREVIEW_DEVICES[args.device as PreviewDevice])
  }
  if (typeof args.width === 'number') widths.push(args.width)
  if (Array.isArray(args.widths)) {
    for (const w of args.widths) {
      if (typeof w === 'number') widths.push(w)
    }
  }
  const unique = [...new Set(widths.length ? widths : [...DEFAULT_WIDTHS])]
  if (unique.length > MAX_SHOTS) {
    throw new AppError('validation_failed', `Ask for at most ${MAX_SHOTS} widths at a time.`, [{ path: 'widths', message: 'Too many.' }])
  }
  for (const w of unique) {
    if (!Number.isInteger(w) || w < MIN_WIDTH || w > MAX_WIDTH) {
      throw new AppError('validation_failed', `Use a whole-pixel width between ${MIN_WIDTH} and ${MAX_WIDTH}.`, [{ path: 'width', message: 'Out of range.' }])
    }
  }
  return unique
}

export interface PreviewSession {
  id: string
  taskType: string
  targetType: 'page' | 'template' | 'brand' | 'media'
  targetId: string
}

export async function renderSessionPreview(
  ctx: ServiceCtx,
  session: PreviewSession,
  args: Record<string, unknown>,
  opts: { filesDir?: string; overlay?: ChangePreviewOverlay } = {},
): Promise<PreviewResult> {
  const widths = parsePreviewWidths(args)
  const html = await previewHtml(ctx, session, opts.overlay)
  const scope = cameraScope(ctx)
  const outDir = opts.filesDir
  if (outDir) mkdirSync(outDir, { recursive: true })
  const images: PreviewImage[] = []
  for (const width of widths) {
    const png = await shootPreview(html, width, scope)
    const buf = await sharp(png).webp({ quality: 80, effort: 3 }).toBuffer()
    const meta = await sharp(buf).metadata()
    const image: PreviewImage = { width, height: meta.height ?? Math.round(width * 0.75), mime: 'image/webp', bytes: buf.length, data: buf.toString('base64') }
    if (outDir) {
      const name = `${session.id.slice(0, 12)}-${width}.webp`
      writeFileSync(join(outDir, name), buf)
      image.path = name
    }
    images.push(image)
  }
  return {
    kind: 'render',
    note: previewNote(session.targetType),
    images,
  }
}

function cameraScope(ctx: ServiceCtx): PreviewCameraScope {
  return { mediaDir: mediaDirOf(ctx), mediaPrefix: previewMediaPrefix(ctx) }
}

function previewNote(targetType: PreviewSession['targetType']): string {
  if (targetType === 'page') return 'Photograph of the draft, from the publish renderer. Not the published page.'
  if (targetType === 'brand') return 'Photograph of a page drawn with the draft brand, from the publish renderer. Not the published look.'
  return 'Photograph of this target. It is not a page, so the picture is the summary, not a laid-out page.'
}

async function previewHtml(ctx: ServiceCtx, session: PreviewSession, overlay?: ChangePreviewOverlay): Promise<string> {
  if (session.targetType === 'page') {
    const { page, doc } = getPage(ctx, session.targetId)
    const rendered = await renderDraftPreview(ctx, doc, { pageId: page.id, path: page.path, overlay })
    return rendered.html
  }
  if (session.targetType === 'brand') return brandPreviewHtml(ctx)
  const { title, lines } = previewCopy(ctx, session)
  const body = lines.map((line) => `<p>${escapeXml(line)}</p>`).join('')
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeXml(title)}</title></head><body><h1>${escapeXml(title)}</h1>${body}</body></html>`
}

/** The home page, else the first page, drawn with the unpublished brand. An empty page still shows that brand. */
async function brandPreviewHtml(ctx: ServiceCtx): Promise<string> {
  const brand = readBrandDoc(ctx, getOrCreateBrand(ctx))
  const page = pageForBrand(ctx)
  if (!page) return (await renderDraftPreview(ctx, emptyPageDoc('Home'), { path: '/', brand })).html
  const { doc } = getPage(ctx, page.id)
  return (await renderDraftPreview(ctx, doc, { pageId: page.id, path: page.path, brand })).html
}

function pageForBrand(ctx: ServiceCtx): { id: string; path: string } | null {
  const rows = ctx.db
    .select({ id: pages.id, path: pages.path })
    .from(pages)
    .where(and(eq(pages.siteId, ctx.siteId), isNull(pages.deletedAt)))
    .orderBy(pages.path)
    .all()
  return rows.find((row) => row.path === '/') ?? rows[0] ?? null
}

function previewCopy(ctx: ServiceCtx, session: PreviewSession): { title: string; lines: string[] } {
  const row = ctx.db.select().from(templates).where(and(eq(templates.id, session.targetId), eq(templates.siteId, ctx.siteId))).get()
  const rules = row ? getTemplateRules(ctx, row.key) : null
  return {
    title: row?.label ?? 'Page type',
    lines: [
      `Key: ${row?.key ?? session.targetId}`,
      rules ? `Allowed: ${rules.allowedBlocks.join(', ') || 'none'}` : 'No rules loaded.',
      rules?.requiredBlocks.length ? `Required: ${rules.requiredBlocks.join(', ')}` : 'No required sections.',
    ],
  }
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
