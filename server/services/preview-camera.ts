// Photographs HTML the publish renderer already returned. Not a second renderer.
import { AppError } from './errors'

export type PreviewCamera = (html: string, width: number) => Promise<Buffer>

let camera: PreviewCamera | null = null

/** Tests pass a camera so they do not launch a browser. Production leaves this unset. */
export function setPreviewCamera(next: PreviewCamera | null) {
  camera = next
}

async function playwrightCamera(html: string, width: number): Promise<Buffer> {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width, height: 720 }, deviceScaleFactor: 1 })
    await page.setContent(html, { waitUntil: 'load', timeout: 15_000 })
    return Buffer.from(await page.screenshot({ type: 'png', fullPage: true }))
  } catch (error) {
    const detail = error instanceof Error ? error.message.split('\n')[0] : 'The browser did not start.'
    throw new AppError('invalid_state', `The draft could not be photographed. ${detail}`)
  } finally {
    await browser.close()
  }
}

export function shootPreview(html: string, width: number): Promise<Buffer> {
  return (camera ?? playwrightCamera)(html, width)
}
