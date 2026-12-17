// A screenshot of a page that uses a photo must actually load that photo.
import { execSync } from 'node:child_process'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ADMIN_EMAIL, PASSWORD, startServer, type TestServer } from './server'
import { Client } from './client'

const REASON = 'The owner asked for a red photograph on this page.'

let server: TestServer
let secret = ''

async function chromiumReady(): Promise<boolean> {
  try {
    const { chromium } = await import('playwright')
    const browser = await chromium.launch({ headless: true })
    await browser.close()
    return true
  } catch {
    return false
  }
}

async function call(name: string, args: Record<string, unknown>) {
  const res = await fetch(`${server.baseUrl}/agent/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'call_tool', arguments: { name, arguments: args } } }),
  })
  const payload = (await res.json()) as { result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { type: string; text?: string }[] } }
  const result = payload.result
  const text = result?.content?.find((part) => part.type === 'text')?.text ?? ''
  return { ok: res.ok && result?.isError !== true, body: result?.isError ? { error: text } : (result?.structuredContent ?? {}), text }
}

beforeAll(async () => {
  if (!(await chromiumReady())) {
    execSync('npx playwright install --only-shell chromium', { stdio: 'inherit', timeout: 180_000 })
  }
  if (!(await chromiumReady())) throw new Error('Chromium did not launch after install.')
  server = await startServer({ SITEBUILDER_AGENT_GATEWAY: '1' })
  const admin = new Client(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)
  const minted = await admin.post('/agent/tokens', { name: 'Screenshot', access: 'draft' })
  if (minted.status !== 200) throw new Error(`token: ${minted.status} ${JSON.stringify(minted.body)}`)
  secret = minted.body.secret as string
}, 180_000)

afterAll(async () => {
  await server?.stop()
})

describe('preview_screenshot loads the page photo', () => {
  it('requests the image, so the red photo is in the WebP', async () => {
    const png = await sharp({ create: { width: 640, height: 400, channels: 3, background: { r: 220, g: 16, b: 16 } } }).png().toBuffer()
    const uploaded = await call('upload_media', {
      files: [{ filename: 'red.png', data_base64: png.toString('base64'), alt: 'A solid red rectangle.' }],
      reason: REASON,
    })
    expect(uploaded.ok, JSON.stringify(uploaded.body)).toBe(true)
    const mediaId = (uploaded.body.results as { media: { media_id: string } }[])[0]!.media.media_id
    const ready = Date.now() + 20_000
    let renditions: string[] = []
    while (Date.now() < ready) {
      const item = await call('get_media', { media_id: mediaId })
      expect(item.ok, JSON.stringify(item.body)).toBe(true)
      const media = item.body.media as { status: string }
      renditions = (item.body.renditions as string[]) ?? []
      if (media.status === 'ready' && renditions.some((name) => name.endsWith('.webp'))) break
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    expect(renditions.some((name) => name.endsWith('.webp')), renditions.join(',')).toBe(true)

    const created = await call('create_page', {
      title: 'Red page',
      page_type: 'standard',
      slug: 'red-page',
      sections: [{ type: 'Hero', props: { heading: 'A red photograph', image: { media: mediaId, alt: 'A solid red rectangle.' } } }],
      reason: REASON,
    })
    expect(created.ok, JSON.stringify(created.body)).toBe(true)
    const pageId = (created.body.result as { page_id: string }).page_id

    const shot = await call('preview_screenshot', { page_id: pageId, device: 'desktop' })
    expect(shot.ok, JSON.stringify(shot.body).slice(0, 500)).toBe(true)
    const images = shot.body.images as { data: string; mime: string }[]
    expect(images[0]?.mime).toBe('image/webp')
    const webp = Buffer.from(images[0]!.data, 'base64')
    const { data, info } = await sharp(webp).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    let red = 0
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i]! > 180 && data[i + 1]! < 80 && data[i + 2]! < 80) red++
    }
    expect(red).toBeGreaterThan(500)
  }, 60_000)
})
