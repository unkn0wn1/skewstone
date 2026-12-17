// Schematic preview images are gone. This photographs the HTML renderPageHtml already returns.
// See ADR 0018, 17 December 2026.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { and, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { sectionOwnProps } from '../../shared/blocks/columns'
import { eachBlock } from '../../shared/blocks/walk'
import type { PageDoc } from '../../shared/page'
import { templates } from '../db/schema'
import type { ServiceCtx } from './context'
import { renderDraftPreview } from './draft-preview'
import { AppError } from './errors'
import { shootPreview } from './preview-camera'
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
  opts: { filesDir?: string } = {},
): Promise<PreviewResult> {
  const widths = parsePreviewWidths(args)
  const html = await previewHtml(ctx, session)
  const outDir = opts.filesDir
  if (outDir) mkdirSync(outDir, { recursive: true })
  const images: PreviewImage[] = []
  for (const width of widths) {
    const png = await shootPreview(html, width)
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
    note: session.targetType === 'page'
      ? 'Photograph of the draft, from the publish renderer. Not the published page.'
      : 'Photograph of this target. It is not a page, so the picture is the summary, not a laid-out page.',
    images,
  }
}

async function previewHtml(ctx: ServiceCtx, session: PreviewSession): Promise<string> {
  if (session.targetType === 'page') {
    const { page, doc } = getPage(ctx, session.targetId)
    const rendered = await renderDraftPreview(ctx, doc, { pageId: page.id, path: page.path })
    return rendered.html
  }
  const { title, lines } = previewCopy(ctx, session)
  const body = lines.map((line) => `<p>${escapeXml(line)}</p>`).join('')
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeXml(title)}</title></head><body><h1>${escapeXml(title)}</h1>${body}</body></html>`
}

function previewCopy(ctx: ServiceCtx, session: PreviewSession): { title: string; lines: string[] } {
  if (session.targetType === 'page') {
    const { page, doc } = getPage(ctx, session.targetId)
    return { title: page.title, lines: [`${page.template} page`, ...blockLines(doc)] }
  }
  if (session.targetType === 'template') {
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
  return { title: 'Brand and design', lines: [`Target: ${session.targetId}`, 'Token and theme preview will use the real renderer later.'] }
}

function blockLines(doc: PageDoc): string[] {
  const visits = [...eachBlock(doc.blocks)]
  if (!visits.length) return ['(no sections yet)']
  return visits.map((visit, index) => {
    const heading = firstString(sectionOwnProps(visit.block), ['heading', 'text', 'title', 'caption'])
    const pad = visit.parentId ? '  ' : ''
    return `${pad}${index + 1}. ${visit.block.type}${heading ? `: ${heading}` : ''}`
  })
}

function firstString(props: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = props[k]
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 80)
  }
  return undefined
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
