// Photographs HTML the publish renderer already returned. Not a second renderer.
// The page is loaded on a private origin and this site's media, uploaded fonts and preview scripts are
// fulfilled here. Every other request is aborted: a preview talks to nothing, and it has no signed-in session.
import { AppError } from './errors'
import { previewAssetBody } from './draft-preview'
import { HOSTED_FONT_DATA } from './fonts-data'
import { mediaNameForPreview, readPreviewMediaFile, resolvePreviewMediaFile } from './preview-media'
import { SVG_CSP } from '../../shared/svg-sanitize'

export const PREVIEW_CAMERA_ORIGIN = 'https://preview.invalid'

export interface PreviewCameraScope {
  /** This site's media directory (mediaDirOf). Only files under its renditions folder are served. */
  mediaDir: string
  /** The prefix previewHtml wrote, with a trailing slash. Another site's prefix is refused. */
  mediaPrefix: string
}

export type PreviewCamera = (html: string, width: number, scope?: PreviewCameraScope) => Promise<Buffer>

export type PreviewAnswer =
  | { kind: 'document' }
  | { kind: 'body'; contentType: string; body: Buffer | string; headers?: Record<string, string> }
  | { kind: 'abort' }

let camera: PreviewCamera | null = null

/** Tests pass a camera so they do not launch a browser. Production leaves this unset. */
export function setPreviewCamera(next: PreviewCamera | null) {
  camera = next
}

const ASSET_PATH = /^\/api\/v1\/preview\/assets\/([^/]+)$/
const FONT_PATH = /^\/fonts\/([a-z0-9-]+\.woff2)$/

/** What the camera should do with one request. Same file lookup as the preview media route. */
export function answerPreviewRequest(url: string, scope: PreviewCameraScope): PreviewAnswer {
  const pathname = pathnameOnOrigin(url)
  if (pathname === null) return { kind: 'abort' }
  if (pathname === '/' || pathname === '/index.html') return { kind: 'document' }
  return answerAsset(pathname) ?? answerFont(pathname) ?? answerMedia(pathname, scope) ?? { kind: 'abort' }
}

interface PreviewBrowser {
  newPage(opts: { viewport: { width: number; height: number }; deviceScaleFactor: number }): Promise<PreviewPage>
  close(): Promise<unknown>
}

interface PreviewPage {
  route(pattern: string, handler: (route: PreviewRoute) => Promise<void>): Promise<unknown>
  goto(url: string, opts: { waitUntil: 'load'; timeout: number }): Promise<unknown>
  evaluate(fn: string | (() => Promise<void>)): Promise<unknown>
  screenshot(opts: { type: 'png'; fullPage: true }): Promise<Uint8Array>
}

interface PreviewRoute {
  request(): { url(): string }
  abort(): Promise<void>
  fulfill(opts: { status: number; contentType: string; body: string | Buffer; headers?: Record<string, string> }): Promise<void>
}

/** Launch sits inside the try, so a missing browser is the same invalid_state as any other camera failure. */
export async function photographDraft(html: string, width: number, scope: PreviewCameraScope, launch: () => Promise<PreviewBrowser>): Promise<Buffer> {
  let browser: PreviewBrowser | undefined
  try {
    browser = await launch()
    const page = await browser.newPage({ viewport: { width, height: 720 }, deviceScaleFactor: 1 })
    await armPreviewRoutes(page, html, scope)
    await page.goto(`${PREVIEW_CAMERA_ORIGIN}/`, { waitUntil: 'load', timeout: 15_000 })
    await page.evaluate(WAIT_FOR_PAINT)
    return Buffer.from(await page.screenshot({ type: 'png', fullPage: true }))
  } catch (error) {
    if (error instanceof AppError) throw error
    const detail = error instanceof Error ? error.message.split('\n')[0] : 'The browser did not start.'
    throw new AppError('invalid_state', `The draft could not be photographed. ${detail}`)
  } finally {
    await browser?.close().catch(() => undefined)
  }
}

export function shootPreview(html: string, width: number, scope?: PreviewCameraScope): Promise<Buffer> {
  const run = camera ?? playwrightCamera
  return run(html, width, scope)
}

async function playwrightCamera(html: string, width: number, scope?: PreviewCameraScope): Promise<Buffer> {
  const { chromium } = await import('playwright')
  const assets = scope ?? { mediaDir: '', mediaPrefix: '/api/v1/preview/media/' }
  return photographDraft(html, width, assets, () => chromium.launch({ headless: true }))
}

async function armPreviewRoutes(page: PreviewPage, html: string, scope: PreviewCameraScope) {
  await page.route('**/*', async (route) => {
    const answer = answerPreviewRequest(route.request().url(), scope)
    if (answer.kind === 'abort') {
      await route.abort()
      return
    }
    if (answer.kind === 'document') {
      await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html })
      return
    }
    await route.fulfill({ status: 200, contentType: answer.contentType, body: answer.body, headers: answer.headers })
  })
}

function pathnameOnOrigin(url: string): string | null {
  try {
    const parsed = new URL(url)
    return parsed.origin === PREVIEW_CAMERA_ORIGIN ? parsed.pathname : null
  } catch {
    return null
  }
}

function answerAsset(pathname: string): PreviewAnswer | null {
  const name = ASSET_PATH.exec(pathname)?.[1]
  if (!name) return null
  const body = previewAssetBody(name)
  if (!body) return { kind: 'abort' }
  return { kind: 'body', contentType: 'text/javascript; charset=utf-8', body }
}

function answerFont(pathname: string): PreviewAnswer | null {
  const name = FONT_PATH.exec(pathname)?.[1]
  if (!name) return null
  const data = HOSTED_FONT_DATA[name]
  if (!data) return { kind: 'abort' }
  return { kind: 'body', contentType: 'font/woff2', body: Buffer.from(data, 'base64') }
}

function answerMedia(pathname: string, scope: PreviewCameraScope): PreviewAnswer | null {
  const name = mediaNameForPreview(pathname, scope.mediaPrefix)
  if (!name) return null
  const file = resolvePreviewMediaFile(scope.mediaDir, name)
  if (!file) return { kind: 'abort' }
  const headers: Record<string, string> = {}
  if (file.mime === 'image/svg+xml') headers['content-security-policy'] = SVG_CSP
  if (file.attachment) headers['content-disposition'] = 'attachment'
  return { kind: 'body', contentType: file.mime, body: readPreviewMediaFile(file), headers }
}

/** Runs in the page. Decode photos and wait for the faces so the picture is not taken early. */
const WAIT_FOR_PAINT = `Promise.all([...document.images].map((img) => img.decode?.().catch(() => undefined)).concat(document.fonts.ready)).then(() => undefined)`
