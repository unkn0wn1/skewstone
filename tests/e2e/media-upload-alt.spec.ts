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

async function agent(page: Page, secret: string, method: string, path: string, data?: unknown) {
  const origin = new URL(page.url()).origin
  const res = await page.request.fetch(path, {
    method,
    headers: { Origin: origin, Accept: 'application/json', Authorization: `Bearer ${secret}` },
    data,
  })
  const text = await res.text()
  const body = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  return { status: res.status(), ok: res.ok(), body, text }
}

test('a token upload without alt succeeds, and publishing a page that uses the photo is blocked until alt is set', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)

  const origin = new URL(page.url()).origin
  const minted = await page.request.fetch('/api/v1/agent/tokens', {
    method: 'POST',
    headers: { Origin: origin, Accept: 'application/json' },
    data: { name: `Upload alt ${Date.now()}`, access: 'draft', rules: [] },
  })
  const mintedText = await minted.text()
  expect(minted.ok(), mintedText).toBeTruthy()
  const secret = String((JSON.parse(mintedText) as { secret?: string }).secret ?? '')
  expect(secret.startsWith('sbt_')).toBe(true)

  const stamp = Date.now()
  const raw = Buffer.alloc(320 * 200 * 3, 24)
  raw[0] = stamp & 255
  raw[1] = (stamp >> 8) & 255
  raw[2] = (stamp >> 16) & 255
  raw[10] = (stamp >> 4) & 255
  raw[100] = (stamp >> 12) & 255
  const png = await sharp(raw, { raw: { width: 320, height: 200, channels: 3 } }).png().toBuffer()
  const uploaded = await agent(page, secret, 'POST', '/agent/v1/media/uploads', {
    files: [{ filename: `bare-${stamp}.png`, data_base64: png.toString('base64') }],
    reason: 'The owner sent this photo and will add alt text later.',
  })
  expect(uploaded.ok, uploaded.text).toBeTruthy()
  const shot = (uploaded.body.results as { media: { media_id: string; alt: string | null; decorative: boolean; use_in_props: { media: string; alt: string } } }[])[0]!.media
  expect(shot.alt).toBeNull()
  expect(shot.decorative).toBe(false)
  expect(shot.use_in_props).toEqual({ media: shot.media_id, alt: '' })

  const created = await agent(page, secret, 'POST', '/agent/v1/edits/create-page', {
    title: `Bare photo ${stamp}`,
    page_type: 'standard',
    slug: `bare-photo-${stamp}`,
    sections: [{ type: 'Image', props: { image: shot.use_in_props } }],
    reason: 'The owner asked for a page that shows this photo.',
  })
  expect(created.ok, created.text).toBeTruthy()
  const pageId = String((created.body.result as { page_id?: string } | undefined)?.page_id ?? '')
  const changeId = String((created.body.change as { id?: string } | undefined)?.id ?? '')
  expect(pageId).toBeTruthy()
  expect(changeId).toBeTruthy()

  const blocked = await agent(page, secret, 'POST', `/agent/v1/pages/${pageId}/publish`, {
    reason: 'Publish the page that uses the photo.',
  })
  expect(blocked.status).toBe(400)
  const error = blocked.body.error as { code?: string; fields?: { message: string }[] }
  expect(error.code).toBe('validation_failed')
  expect((error.fields ?? []).map((field) => field.message).join(' ')).toMatch(/alt text/)

  const alt = `E2E orange square ${stamp}`
  const set = await agent(page, secret, 'POST', `/agent/v1/media/${shot.media_id}/alt`, {
    alt,
    reason: 'The owner described the photo.',
  })
  expect(set.ok, set.text).toBeTruthy()
  const saved = (set.body.media as { use_in_props: { media: string; alt: string } }).use_in_props
  expect(saved).toEqual({ media: shot.media_id, alt })

  const read = await agent(page, secret, 'GET', `/agent/v1/page?page_id=${encodeURIComponent(pageId)}`)
  expect(read.ok, read.text).toBeTruthy()
  const blockId = String((read.body.sections as { type: string; block_id: string }[]).find((section) => section.type === 'Image')?.block_id ?? '')
  expect(blockId).toBeTruthy()
  const edited = await agent(page, secret, 'POST', '/agent/v1/edits/component', {
    page_id: pageId,
    block_id: blockId,
    props: { image: saved },
    change_id: changeId,
    reason: 'Put the alt text on the photo.',
  })
  expect(edited.ok, edited.text).toBeTruthy()

  const published = await agent(page, secret, 'POST', `/agent/v1/pages/${pageId}/publish`, {
    reason: 'The photo now has alt text.',
  })
  expect(published.ok, published.text).toBeTruthy()
  expect(published.body.jobId).toBeTruthy()

  await expect.poll(async () => {
    const res = await page.request.get(`/api/v1/pages/${pageId}`, { headers: { Origin: origin, Accept: 'application/json' } })
    if (!res.ok()) return `http ${res.status()}`
    const body = (await res.json()) as { page?: { workflowState?: string } }
    return body.page?.workflowState ?? 'missing'
  }, { timeout: 45_000 }).toBe('published')
})
