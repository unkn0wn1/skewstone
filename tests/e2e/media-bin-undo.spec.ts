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

function uploadedId(text: string): string {
  const body = JSON.parse(text) as { results: { media: { media_id: string } }[] }
  const id = body.results[0]?.media.media_id
  if (!id) throw new Error(`upload did not return a media id: ${text}`)
  return id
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

test('binning a photo from the media panel sends a reason and undo puts it back', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)

  const origin = new URL(page.url()).origin
  const name = `panel-bin-${Date.now()}`
  const stamp = Date.now()
  const raw = Buffer.alloc(320 * 200 * 3, 24)
  raw[0] = stamp & 255
  raw[1] = (stamp >> 8) & 255
  raw[2] = (stamp >> 16) & 255
  raw[10] = (stamp >> 4) & 255
  raw[100] = (stamp >> 12) & 255
  raw[1000] = (stamp >> 20) & 255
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
  const mediaId = uploadedId(uploadText)
  const beforeChanges = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const beforeIds = new Set((beforeChanges.changes as { id: string }[]).map((item) => item.id))

  await page.goto('/media')
  await page.getByRole('button', { name: `${name}.png` }).click()
  const bin = page.getByRole('button', { name: 'Bin', exact: true })
  await expect(bin).toBeVisible({ timeout: 20_000 })
  await bin.scrollIntoViewIfNeeded()
  let confirmMessage = ''
  page.once('dialog', (dialog) => {
    confirmMessage = `${dialog.type()}: ${dialog.message()}`
    return dialog.accept()
  })
  const deleted = page.waitForRequest((req) => req.method() === 'POST' && req.url().includes('/api/v1/manage/media/delete'))
  await bin.click()
  expect(confirmMessage).toBe('confirm: Move this photo to the bin?')
  const sent = (await deleted).postDataJSON() as Record<string, unknown>
  expect(sent).toEqual({ media_id: mediaId, reason: 'Moved the photo to the bin in the media library' })

  await expect(page.getByRole('button', { name: `${name}.png` })).toHaveCount(0)
  const library = await apiJson(page, 'GET', `/api/v1/media?search=${encodeURIComponent(name)}`)
  expect((library.items as { id: string }[]).some((item) => item.id === mediaId)).toBe(false)

  const changes = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (changes.changes as { id: string; title: string }[]).find((item) => item.title === 'delete_media' && !beforeIds.has(item.id))
  expect(change, JSON.stringify(changes.changes)).toBeTruthy()
  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, { reason: 'E2E undoing the media bin.' })

  const after = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
  expect((after.media as { deletedAt?: string | null }).deletedAt ?? null).toBeNull()
  const undone = await apiJson(page, 'GET', `/api/v1/agent/changes/${change!.id}/preview`)
  expect(undone.change.status).toBe('undone')

  await page.reload()
  await expect(page.getByRole('button', { name: `${name}.png` })).toBeVisible({ timeout: 20_000 })
})
