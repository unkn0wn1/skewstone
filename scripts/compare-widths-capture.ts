// Photograph pages with Playwright Chromium and compose a labelled strip.
import { chromium, type Browser, type Page } from 'playwright'
import { COLLECT_PAGE_OVERFLOW, type OverflowReport } from './compare-widths-overflow'
import { hostOf } from './compare-widths-args'

export const GOTO_TIMEOUT_MS = 45_000
export const IDLE_TIMEOUT_MS = 12_000
const VIEWPORT_HEIGHT = 900
const LABEL_HEIGHT = 28
const DIVIDER = 2

export interface CaptureResult {
  png: Buffer
  overflow: OverflowReport
}

export async function launchBrowser(): Promise<Browser> {
  return chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
}

export async function capturePage(
  browser: Browser,
  url: string,
  width: number,
  height: number,
  dismiss: string | null,
): Promise<CaptureResult> {
  const page = await browser.newPage({
    viewport: { width, height: VIEWPORT_HEIGHT },
    deviceScaleFactor: 1,
  })
  try {
    await openPage(page, url)
    if (dismiss) await hideSelector(page, dismiss)
    const overflow = await page.evaluate(COLLECT_PAGE_OVERFLOW) as OverflowReport
    if (dismiss) await hideSelector(page, dismiss)
    const full = await page.screenshot({ fullPage: true, type: 'png' })
    const png = await cropShot(browser, full, width, height)
    return { png, overflow }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Could not load ${url} at ${width}px: ${message}`)
  } finally {
    await page.close()
  }
}

async function openPage(page: Page, url: string): Promise<void> {
  const response = await page.goto(url, { waitUntil: 'load', timeout: GOTO_TIMEOUT_MS })
  if (response && response.status() >= 400) {
    throw new Error(`HTTP ${response.status()}`)
  }
  try {
    await page.waitForLoadState('networkidle', { timeout: IDLE_TIMEOUT_MS })
  } catch {
    // Slow sites with analytics often never go idle. Continue with what loaded.
  }
}

async function hideSelector(page: Page, selector: string): Promise<void> {
  try {
    await page.waitForSelector(selector, { timeout: 5_000, state: 'attached' }).catch(() => undefined)
    // Remove nodes rather than injecting CSS: published Skewstone pages send a strict style-src CSP.
    await page.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).forEach((node) => node.remove())`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Could not hide "${selector}": ${message}`)
  }
}

export async function composeStrip(
  browser: Browser,
  shots: { url: string; png: Buffer }[],
  width: number,
  cropHeight: number,
): Promise<Buffer> {
  const columns = shots.map((shot) => columnHtml(shot, width, cropHeight)).join(`<div class="div"></div>`)
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;background:#1a1a1a}
    .row{display:flex;align-items:stretch}
    .col{background:#fff;width:${width}px;flex:0 0 ${width}px}
    .label{width:${width}px;height:${LABEL_HEIGHT}px;box-sizing:border-box;padding:6px 8px;font:12px/16px sans-serif;background:#111;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .div{width:${DIVIDER}px;background:#e11d48}
    img{display:block}
  </style></head><body><div class="row">${columns}</div></body></html>`
  const expectedWidth = shots.length * width + Math.max(shots.length - 1, 0) * DIVIDER
  const page = await browser.newPage({ viewport: { width: Math.max(expectedWidth, 1), height: 600 }, deviceScaleFactor: 1 })
  try {
    await page.setContent(html, { waitUntil: 'load' })
    const size = await page.evaluate(`({
      width: Math.ceil(document.documentElement.scrollWidth),
      height: Math.ceil(document.documentElement.scrollHeight),
    })`) as { width: number; height: number }
    await page.setViewportSize({ width: Math.max(size.width, 1), height: Math.max(Math.min(size.height, 16_000), 1) })
    return await page.screenshot({ fullPage: true, type: 'png' })
  } finally {
    await page.close()
  }
}

function columnHtml(shot: { url: string; png: Buffer }, width: number, cropHeight: number): string {
  const src = `data:image/png;base64,${shot.png.toString('base64')}`
  const crop = cropHeight > 0 ? `height:${cropHeight}px;overflow:hidden` : ''
  const label = `${escapeHtml(hostOf(shot.url))} · ${width}px`
  return `<div class="col"><div class="label">${label}</div><div style="width:${width}px;${crop}"><img src="${src}" width="${width}" alt=""></div></div>`
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function pngHeight(png: Buffer): number {
  return png.readUInt32BE(20)
}

async function cropShot(browser: Browser, png: Buffer, width: number, height: number): Promise<Buffer> {
  if (height === 0) return png
  const crop = Math.min(height, pngHeight(png))
  if (crop === pngHeight(png)) return png
  const src = `data:image/png;base64,${png.toString('base64')}`
  const html = `<!doctype html><html><head><style>html,body{margin:0}div{width:${width}px;height:${crop}px;overflow:hidden}img{display:block;width:${width}px}</style></head><body><div><img src="${src}" alt=""></div></body></html>`
  const page = await browser.newPage({ viewport: { width, height: crop }, deviceScaleFactor: 1 })
  try {
    await page.setContent(html, { waitUntil: 'load' })
    return await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height: crop } })
  } finally {
    await page.close()
  }
}
