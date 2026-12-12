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
  await apiJson(page, 'PATCH', `/api/v1/media/${mediaId}`, { alt: nextAlt })
  const mid = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
  expect((mid.media as { alt: string }).alt).toBe(nextAlt)

  const changes = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (changes.changes as { id: string; title: string }[]).find((c) => c.title === 'update_media')
  expect(change, JSON.stringify(changes)).toBeTruthy()

  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, {
    reason: 'E2E undoing the media alt update.',
  })

  const after = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
  expect((after.media as { alt: string | null }).alt).toBe(before)

  const undone = await apiJson(page, 'GET', `/api/v1/agent/changes/${change!.id}/preview`)
  expect(undone.change.status).toBe('undone')
})
