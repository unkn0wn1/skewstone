// A full-page photograph must paint lazy photos below the fold, including decoding="async".
import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import { CAPTURE_VIEWPORT_HEIGHT, photographDraft, type PreviewCameraScope } from '../../server/services/preview-camera'

const PREFIX = '/api/v1/preview/media/'
const PHOTOS = [
  { id: 'med_00000000000000000000000001', color: { r: 220, g: 16, b: 16 } },
  { id: 'med_00000000000000000000000003', color: { r: 16, g: 180, b: 16 } },
  { id: 'med_00000000000000000000000004', color: { r: 16, g: 16, b: 220 } },
  { id: 'med_00000000000000000000000005', color: { r: 220, g: 180, b: 16 } },
  { id: 'med_00000000000000000000000006', color: { r: 180, g: 16, b: 180 } },
  { id: 'med_00000000000000000000000007', color: { r: 16, g: 180, b: 180 } },
] as const

async function chromiumReady(): Promise<boolean> {
  try {
    const browser = await chromium.launch({ headless: true })
    await browser.close()
    return true
  } catch {
    return false
  }
}

function mediaDir(): string {
  const root = join(tmpdir(), `sb-camera-lazy-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  mkdirSync(join(root, 'renditions'), { recursive: true })
  return root
}

function pictures(): string {
  return PHOTOS.map((photo) => {
    const avif = [320, 640, 960, 1280].map((w) => `${PREFIX}${photo.id}-${w}.avif ${w}w`).join(', ')
    const webp = [320, 640, 960, 1280].map((w) => `${PREFIX}${photo.id}-${w}.webp ${w}w`).join(', ')
    return `<picture><source type="image/avif" srcset="${avif}" sizes="30vw"><source type="image/webp" srcset="${webp}" sizes="30vw"><img src="${PREFIX}${photo.id}-1280.webp" alt="" width="800" height="800" loading="lazy" decoding="async" style="display:inline-block;width:30vw;height:auto"></picture>`
  }).join('')
}

function pageHtml(): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;background:#fff}</style></head><body><div style="height:2400px;background:#ddd"></div>${pictures()}</body></html>`
}

function heroHtml(): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;background:#fff}.hero.hero-full{min-height:100vh;min-height:100svh;background:#282828}</style></head><body><section class="hero hero-full"></section>${pictures()}</body></html>`
}

function countColor(data: Buffer, channels: number, color: { r: number; g: number; b: number }): number {
  let n = 0
  for (let i = 0; i < data.length; i += channels) {
    if (Math.abs(data[i]! - color.r) < 40 && Math.abs(data[i + 1]! - color.g) < 40 && Math.abs(data[i + 2]! - color.b) < 40) n++
  }
  return n
}

function heroRows(data: Buffer, width: number, height: number, channels: number): number {
  let rows = 0
  for (let y = 0; y < height; y++) {
    const i = (y * width + Math.floor(width / 2)) * channels
    if (Math.abs(data[i]! - 40) < 20 && Math.abs(data[i + 1]! - 40) < 20 && Math.abs(data[i + 2]! - 40) < 20) rows++
    else if (rows > 0) break
  }
  return rows
}

async function writePhotos(dir: string) {
  for (const photo of PHOTOS) {
    for (const w of [320, 640, 960, 1280]) {
      const bytes = await sharp({ create: { width: w, height: w, channels: 3, background: photo.color } }).webp().toBuffer()
      writeFileSync(join(dir, 'renditions', `${photo.id}-${w}.webp`), bytes)
      writeFileSync(join(dir, 'renditions', `${photo.id}-${w}.avif`), await sharp(bytes).avif().toBuffer())
    }
  }
}

beforeAll(async () => {
  if (!(await chromiumReady())) {
    execSync('npx playwright install --only-shell chromium', { stdio: 'inherit', timeout: 180_000 })
  }
  if (!(await chromiumReady())) throw new Error('Chromium did not launch after install.')
}, 180_000)

describe('preview camera lazy photos', () => {
  it('paints lazy decoding=async photos that sit below the fold', async () => {
    const dir = mediaDir()
    await writePhotos(dir)
    const scope: PreviewCameraScope = { mediaDir: dir, mediaPrefix: PREFIX }
    const png = await photographDraft(pageHtml(), 1280, scope, () => chromium.launch({ headless: true }))
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    expect(info.height).toBeGreaterThan(2400)
    for (const photo of PHOTOS) {
      expect(countColor(data, info.channels, photo.color), photo.id).toBeGreaterThan(5_000)
    }
  }, 60_000)

  it('keeps a full-height hero at the opening viewport and still paints photos below it', async () => {
    const dir = mediaDir()
    await writePhotos(dir)
    const scope: PreviewCameraScope = { mediaDir: dir, mediaPrefix: PREFIX }
    const png = await photographDraft(heroHtml(), 1280, scope, () => chromium.launch({ headless: true }))
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const hero = heroRows(data, info.width, info.height, info.channels)
    expect(hero).toBeGreaterThan(CAPTURE_VIEWPORT_HEIGHT - 40)
    expect(hero).toBeLessThan(CAPTURE_VIEWPORT_HEIGHT + 40)
    expect(info.height).toBeGreaterThan(hero + 400)
    for (const photo of PHOTOS) {
      expect(countColor(data, info.channels, photo.color), photo.id).toBeGreaterThan(5_000)
    }
  }, 60_000)
})
