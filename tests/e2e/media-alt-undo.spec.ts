import { expect, test, type Page } from 'playwright/test'
import sharp from 'sharp'
import { defaultCropRect } from '../../shared/crop'
import { openOwnedEditor } from './owned-page'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

function uploadedMedia(text: string): { media_id: string; alt: string | null } {
  const body = JSON.parse(text) as { results: { media: { media_id: string; alt: string | null } }[] }
  const media = body.results[0]?.media
  if (!media?.media_id) throw new Error(`upload did not return a media id: ${text}`)
  return media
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
  const stamp = Date.now()
  const raw = Buffer.alloc(320 * 200 * 3, 70)
  raw[0] = stamp & 255
  raw[1] = (stamp >> 8) & 255
  raw[2] = (stamp >> 16) & 255
  raw[50] = (stamp >> 4) & 255
  const png = await sharp(raw, { raw: { width: 320, height: 200, channels: 3 } }).png().toBuffer()
  const name = `undo-alt-${stamp}.png`
  const upload = await page.request.fetch('/api/v1/media', {
    method: 'POST',
    headers: { Origin: origin },
    multipart: {
      file: { name, mimeType: 'image/png', buffer: png },
      reason: `Uploaded ${name} in the media library`,
    },
  })
  const uploadText = await upload.text()
  expect(upload.ok(), `POST /api/v1/media ${upload.status()}: ${uploadText}`).toBeTruthy()
  const uploaded = uploadedMedia(uploadText)
  const mediaId = uploaded.media_id
  const before = uploaded.alt

  const nextAlt = `E2E undo alt ${Date.now()}`
  await apiJson(page, 'POST', `/api/v1/media/${mediaId}/alt`, { alt: nextAlt, reason: 'Saved alt text in the media library' })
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
  const stamp = Date.now()
  const raw = Buffer.alloc(320 * 200 * 3, 90)
  raw[0] = stamp & 255
  raw[1] = (stamp >> 8) & 255
  raw[2] = (stamp >> 16) & 255
  raw[80] = (stamp >> 4) & 255
  const png = await sharp(raw, { raw: { width: 320, height: 200, channels: 3 } }).png().toBuffer()
  const upload = await page.request.fetch('/api/v1/media', {
    method: 'POST',
    headers: { Origin: origin },
    multipart: {
      file: { name: `${name}.png`, mimeType: 'image/png', buffer: png },
      reason: `Uploaded ${name}.png in the media library`,
    },
  })
  const uploadText = await upload.text()
  expect(upload.ok(), uploadText).toBeTruthy()
  const mediaId = uploadedMedia(uploadText).media_id

  await page.goto('/media')
  await page.getByRole('button', { name: `${name}.png` }).click()
  const field = page.getByLabel('Alt text')
  await expect(field).toBeVisible({ timeout: 20_000 })

  const nextAlt = `Panel alt ${Date.now()}`
  const patch = page.waitForRequest((req) => req.method() === 'POST' && req.url().includes(`/api/v1/media/${mediaId}/alt`))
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
    multipart: {
      file: { name: `${name}.png`, mimeType: 'image/png', buffer: png },
      reason: `Uploaded ${name}.png in the media library`,
    },
  })
  const uploadText = await upload.text()
  expect(upload.ok(), uploadText).toBeTruthy()
  const mediaId = uploadedMedia(uploadText).media_id
  await expect.poll(async () => {
    const got = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
    return (got.media as { status: string }).status
  }, { timeout: 20_000 }).toBe('ready')

  await page.goto('/media')
  await page.getByRole('button', { name: `${name}.png` }).click()
  const photo = page.locator('aside img.cursor-crosshair')
  await expect(photo).toBeVisible({ timeout: 20_000 })

  const patch = page.waitForRequest((req) => req.method() === 'POST' && req.url().includes(`/api/v1/media/${mediaId}/focal-point`))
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
  await expect(page.locator('aside span.pointer-events-none.rounded-full')).toBeVisible({ timeout: 20_000 })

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

test('approving a crop in the editor sends ratio, rect and reason, and undo restores the prior state', async ({ page }, info) => {
  test.setTimeout(90_000)
  await signIn(page)

  const origin = new URL(page.url()).origin
  const name = `panel-crop-${Date.now()}`
  const stamp = Date.now()
  const raw = Buffer.alloc(640 * 400 * 3, 30)
  raw[0] = stamp & 255
  raw[1] = (stamp >> 8) & 255
  raw[2] = (stamp >> 16) & 255
  raw[stamp % 400] = (stamp >> 4) & 255
  const png = await sharp(raw, { raw: { width: 640, height: 400, channels: 3 } }).png().toBuffer()
  const upload = await page.request.fetch('/api/v1/media', {
    method: 'POST',
    headers: { Origin: origin },
    multipart: {
      file: { name: `${name}.png`, mimeType: 'image/png', buffer: png },
      reason: `Uploaded ${name}.png in the media library`,
    },
  })
  const uploadText = await upload.text()
  expect(upload.ok(), uploadText).toBeTruthy()
  const mediaId = uploadedMedia(uploadText).media_id
  await expect.poll(async () => {
    const got = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
    const media = got.media as { status: string; width: number | null; height: number | null }
    return media.status === 'ready' && !!media.width && !!media.height
  }, { timeout: 20_000 }).toBe(true)
  const ready = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
  const photo = ready.media as { width: number; height: number; focalX: number | null; focalY: number | null }
  const ratio = '16:9'
  const rect = defaultCropRect({ width: photo.width, height: photo.height, focalX: photo.focalX, focalY: photo.focalY }, ratio)
  const beforeChanges = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const beforeIds = new Set((beforeChanges.changes as { id: string }[]).map((item) => item.id))

  await openOwnedEditor(page, info, {
    label: 'Crop',
    blocks: [{ type: 'Hero', props: { heading: 'Crop this photo', image: { media: mediaId, alt: 'A field in a unique colour' } } }],
  })
  await page.getByRole('button', { name: 'Outline', exact: true }).click()
  await page.getByRole('button', { name: /Hero/ }).click()
  await page.getByRole('button', { name: 'Crop', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: /Crop for Photo/ })).toBeVisible({ timeout: 20_000 })
  await expect(dialog.getByRole('button', { name: 'Resize crop' })).toBeVisible()

  const posted = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().includes(`/api/v1/media/${mediaId}/crop`))
  await dialog.getByRole('button', { name: 'Use this crop' }).click()
  const response = await posted
  const responseText = await response.text()
  expect(response.ok(), responseText).toBeTruthy()
  const sent = response.request().postDataJSON() as Record<string, unknown>
  expect(sent).toEqual({ ratio, rect, reason: `Approved the ${ratio} crop in the media library` })

  const mid = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
  expect(mid.crops).toEqual([expect.objectContaining({ ratio, breakpoint: 'all', ...rect })])

  const changes = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (changes.changes as { id: string; title: string }[]).find((item) => item.title === 'approve_media_crop' && !beforeIds.has(item.id))
  expect(change, JSON.stringify(changes.changes)).toBeTruthy()
  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, { reason: 'E2E undoing the crop.' })

  const after = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
  expect(after.crops).toEqual([])
  const undone = await apiJson(page, 'GET', `/api/v1/agent/changes/${change!.id}/preview`)
  expect(undone.change.status).toBe('undone')
})
