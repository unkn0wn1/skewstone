import { expect, test, type Page } from 'playwright/test'
import sharp from 'sharp'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

async function apiJson(page: Page, method: string, path: string, body?: unknown) {
  const origin = new URL(page.url()).origin
  const res = await page.request.fetch(path, {
    method,
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    data: body,
  })
  const text = await res.text()
  expect(res.ok(), `${method} ${path} ${res.status()}: ${text}`).toBeTruthy()
  return text ? JSON.parse(text) : {}
}

test('undoing a media alt update restores the prior alt', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)

  const origin = new URL(page.url()).origin
  const png = await sharp({ create: { width: 320, height: 200, channels: 3, background: '#4a8' } }).png().toBuffer()
  const upload = await page.request.fetch('/api/v1/media', {
    method: 'POST',
    headers: { Origin: origin },
    multipart: {
      file: { name: `undo-alt-${Date.now()}.png`, mimeType: 'image/png', buffer: png },
    },
  })
  const uploadText = await upload.text()
  expect(upload.ok(), `POST /api/v1/media ${upload.status()}: ${uploadText}`).toBeTruthy()
  const uploaded = JSON.parse(uploadText) as { media: { id: string; alt: string | null } }
  const mediaId = uploaded.media.id
  const before = uploaded.media.alt

  const nextAlt = `E2E undo alt ${Date.now()}`
  await apiJson(page, 'PATCH', `/api/v1/media/${mediaId}`, { alt: nextAlt, reason: 'Saved alt text in the media library' })
  const mid = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
  expect((mid.media as { alt: string }).alt).toBe(nextAlt)

  const changes = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (changes.changes as { id: string; title: string }[]).find((c) => c.title === 'set_alt_text')
  expect(change, JSON.stringify(changes)).toBeTruthy()

  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, {
    reason: 'E2E undoing the media alt update.',
  })

  const after = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
  expect((after.media as { alt: string | null }).alt).toBe(before)

  const undone = await apiJson(page, 'GET', `/api/v1/agent/changes/${change!.id}/preview`)
  expect(undone.change.status).toBe('undone')
})

test('saving alt text in the media panel sends the shared body and survives a reload', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)

  const origin = new URL(page.url()).origin
  const name = `panel-alt-${Date.now()}`
  const png = await sharp({ create: { width: 320, height: 200, channels: 3, background: { r: Date.now() % 250, g: 90, b: 160 } } }).png().toBuffer()
  const upload = await page.request.fetch('/api/v1/media', {
    method: 'POST',
    headers: { Origin: origin },
    multipart: { file: { name: `${name}.png`, mimeType: 'image/png', buffer: png } },
  })
  expect(upload.ok(), await upload.text()).toBeTruthy()
  const mediaId = (JSON.parse(await upload.text()) as { media: { id: string } }).media.id

  await page.goto('/media')
  await page.getByRole('button', { name: `${name}.png` }).click()
  const field = page.getByLabel('Alt text')
  await expect(field).toBeVisible({ timeout: 20_000 })

  const nextAlt = `Panel alt ${Date.now()}`
  const patch = page.waitForRequest((req) => req.method() === 'PATCH' && req.url().includes(`/api/v1/media/${mediaId}`))
  await field.fill(nextAlt)
  await field.blur()
  const body = (await patch).postDataJSON() as Record<string, unknown>
  expect(body).toEqual({ alt: nextAlt, decorative: false, reason: 'Saved alt text in the media library' })

  await expect.poll(async () => {
    const got = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
    return (got.media as { alt: string | null; status: string }).alt === nextAlt && (got.media as { status: string }).status === 'ready'
  }).toBe(true)

  await page.reload()
  await page.getByRole('button', { name: nextAlt }).click()
  await expect(page.getByLabel('Alt text')).toHaveValue(nextAlt, { timeout: 20_000 })

  const changes = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  expect((changes.changes as { title: string }[]).some((c) => c.title === 'set_alt_text')).toBe(true)
})

test('clicking a photo sets the focal point, shows the marker, and undo restores it', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)

  const origin = new URL(page.url()).origin
  const name = `panel-focal-${Date.now()}`
  const stamp = Date.now()
  const raw = Buffer.alloc(320 * 200 * 3, 40)
  raw[0] = stamp & 255
  raw[1] = (stamp >> 8) & 255
  raw[2] = (stamp >> 16) & 255
  raw[3] = (stamp >> 4) & 255
  const png = await sharp(raw, { raw: { width: 320, height: 200, channels: 3 } }).png().toBuffer()
  const upload = await page.request.fetch('/api/v1/media', {
    method: 'POST',
    headers: { Origin: origin },
    multipart: { file: { name: `${name}.png`, mimeType: 'image/png', buffer: png } },
  })
  const uploadText = await upload.text()
  expect(upload.ok(), uploadText).toBeTruthy()
  const mediaId = (JSON.parse(uploadText) as { media: { id: string } }).media.id
  await expect.poll(async () => {
    const got = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
    return (got.media as { status: string }).status
  }, { timeout: 20_000 }).toBe('ready')

  await page.goto('/media')
  await page.getByRole('button', { name: `${name}.png` }).click()
  const photo = page.locator('aside img.cursor-crosshair')
  await expect(photo).toBeVisible({ timeout: 20_000 })

  const patch = page.waitForRequest((req) => req.method() === 'PATCH' && req.url().includes(`/api/v1/media/${mediaId}`))
  const point = await photo.evaluate((img: HTMLImageElement) => {
    const rect = img.getBoundingClientRect()
    const event = new MouseEvent('click', { bubbles: true, clientX: rect.left + rect.width / 4, clientY: rect.top + rect.height / 2 })
    img.dispatchEvent(event)
    const round = (n: number) => Math.round(n * 10) / 10
    const clamp = (n: number) => Math.min(100, Math.max(0, n))
    const box = img.getBoundingClientRect()
    return {
      x: round(clamp(((event.clientX - box.left) / box.width) * 100)),
      y: round(clamp(((event.clientY - box.top) / box.height) * 100)),
    }
  })
  const body = (await patch).postDataJSON() as Record<string, unknown>
  expect(body).toEqual({ focal: point, reason: 'Set the focal point in the media library' })
  expect(point.x).toBeGreaterThan(20)
  expect(point.x).toBeLessThan(30)
  expect(point.y).toBeGreaterThan(45)
  expect(point.y).toBeLessThan(55)

  const mid = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
  const stored = mid.media as { width: number; height: number; focalX: number | null; focalY: number | null }
  expect(stored.focalX).toBe(Math.min(stored.width, Math.round((stored.width * point.x) / 100)))
  expect(stored.focalY).toBe(Math.min(stored.height, Math.round((stored.height * point.y) / 100)))

  await page.reload()
  await page.getByRole('button', { name: `${name}.png` }).click()
  await expect(page.locator('aside span.rounded-full')).toBeVisible({ timeout: 20_000 })

  const changes = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (changes.changes as { id: string; title: string }[]).find((item) => item.title === 'set_media_focal_point')
  expect(change, JSON.stringify(changes)).toBeTruthy()
  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, { reason: 'E2E undoing the focal point.' })

  const after = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
  expect((after.media as { focalX: number | null }).focalX).toBeNull()
  expect((after.media as { focalY: number | null }).focalY).toBeNull()
  const undone = await apiJson(page, 'GET', `/api/v1/agent/changes/${change!.id}/preview`)
  expect(undone.change.status).toBe('undone')
})
