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
  goto(url: string, opts: { waitUntil: 'domcontentloaded'; timeout: number }): Promise<unknown>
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
    const page = await browser.newPage({ viewport: { width, height: CAPTURE_VIEWPORT_HEIGHT }, deviceScaleFactor: 1 })
    // Eager images would hold `load` open. Parse first, then wait a bounded time for the photos.
    await armPreviewRoutes(page, prepareCaptureHtml(html), scope)
    await page.goto(`${PREVIEW_CAMERA_ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 15_000 })
    await page.evaluate(WAIT_FOR_PAINT)
    await page.evaluate('window.scrollTo(0, 0)')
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
  return run(prepareCaptureHtml(html), width, scope)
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

/** How long the camera waits for photos. A slow image does not fail the photograph. */
export const CAPTURE_IMAGE_WAIT_MS = 4_000

/** Viewport height used for layout. Heroes sized in vh stay at this height. */
export const CAPTURE_VIEWPORT_HEIGHT = 720

/**
 * Make every photo start loading. A `loading="lazy"` image can still be blank when the picture is taken,
 * because the browser has not fetched it yet.
 */
export function prepareCaptureHtml(html: string): string {
  return html.replace(/<img\b([^>]*?)>/gi, (whole, attrs: string) => {
    if (!/\bloading\s*=\s*(["'])lazy\1/i.test(attrs)) return whole
    return `<img${attrs.replace(/\bloading\s*=\s*(["'])lazy\1/i, 'loading="eager"')}>`
  })
}

/**
 * Force eager loading, wait until each photo has finished loading, then decode it.
 * `decoding="async"` can leave a loaded photo blank in a full-page shot. Scroll through
 * the page in viewport steps so off-screen photos paint, then return to the top.
 * The viewport height stays at the opening size so vh heroes match a visitor's screen.
 * The wait is bounded: a slow photo does not fail the photograph.
 */
export const WAIT_FOR_PAINT = `(() => {
  const budget = ${CAPTURE_IMAGE_WAIT_MS}
  const deadline = Date.now() + budget
  const left = () => Math.max(0, deadline - Date.now())
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()))
  const photos = () => [...document.images]
  const forceEager = () => { for (const img of photos()) img.loading = 'eager' }
  const loaded = (img) => img.complete
  const waitForLoad = (img) => {
    if (loaded(img)) return Promise.resolve()
    return new Promise((resolve) => {
      const done = () => { img.removeEventListener('load', done); img.removeEventListener('error', done); resolve() }
      img.addEventListener('load', done)
      img.addEventListener('error', done)
    })
  }
  const decodePhoto = async (img) => {
    if (!img.complete || img.naturalWidth === 0 || !img.decode) return img.complete
    try {
      await img.decode()
      return true
    } catch {
      return false
    }
  }
  const paintOffscreen = async () => {
    const step = Math.max(1, window.innerHeight)
    const pageHeight = () => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)
    for (let y = 0; y < pageHeight() && left() > 0; y += step) {
      window.scrollTo(0, y)
      await frame()
    }
    window.scrollTo(0, 0)
    await frame()
  }
  const ready = (async () => {
    forceEager()
    while (left() > 0) {
      forceEager()
      const imgs = photos()
      const waiting = imgs.filter((img) => !loaded(img))
      if (waiting.length) {
        await Promise.race([Promise.all(waiting.map(waitForLoad)), pause(left())])
        continue
      }
      const decoded = await Promise.all(imgs.map(decodePhoto))
      if (decoded.every(Boolean) && photos().every(loaded)) break
      await pause(Math.min(20, left()))
    }
    await paintOffscreen()
  })()
  const timeout = pause(budget)
  const fonts = Promise.race([document.fonts.ready, timeout])
  return Promise.race([Promise.all([ready, fonts]), timeout])
})()`
