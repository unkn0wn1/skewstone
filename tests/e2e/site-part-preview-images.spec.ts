import { expect, test, type Page } from 'playwright/test'
import sharp from 'sharp'
import { createOwnedPage } from './owned-page'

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
    headers: { Origin: origin, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    data: body,
  })
  const text = await res.text()
  expect(res.ok(), `${method} ${path} ${res.status()}: ${text.slice(0, 500)}`).toBeTruthy()
  return text ? JSON.parse(text) : {}
}

async function uploadPhoto(page: Page, stamp: string): Promise<string> {
  const origin = new URL(page.url()).origin
  const raw = Buffer.alloc(640 * 400 * 3, 90)
  raw[0] = stamp.length
  const png = await sharp(raw, { raw: { width: 640, height: 400, channels: 3 } }).png().toBuffer()
  const upload = await page.request.fetch('/api/v1/media', {
    method: 'POST',
    headers: { Origin: origin },
    multipart: {
      file: { name: `site-part-preview-${stamp}.png`, mimeType: 'image/png', buffer: png },
      reason: 'Photo for the site-part preview size check',
    },
  })
  const text = await upload.text()
  expect(upload.ok(), `POST /api/v1/media ${upload.status()}: ${text}`).toBeTruthy()
  const mediaId = String((JSON.parse(text) as { results?: { media?: { media_id?: string } }[] }).results?.[0]?.media?.media_id ?? '')
  expect(mediaId, text).toBeTruthy()
  await expect.poll(async () => {
    const got = await apiJson(page, 'GET', `/api/v1/media/${mediaId}`)
    return (got.media as { status?: string } | undefined)?.status ?? 'missing'
  }, { timeout: 30_000 }).toBe('ready')
  await apiJson(page, 'POST', `/api/v1/media/${mediaId}/alt`, { alt: 'A studio photograph.', reason: 'Alt text for the site-part preview size check' })
  return mediaId
}

async function previewBounds(page: Page) {
  return page.evaluate(() => {
    const host = document.querySelector('[data-rendered-page]')
    const iframe = document.querySelector<HTMLIFrameElement>('iframe[data-front], iframe[title="Page preview"]')
    const doc = iframe?.contentDocument
    const images = doc ? [...doc.images] : []
    let largest = 0
    for (const img of images) {
      const box = img.getBoundingClientRect()
      largest = Math.max(largest, box.width, box.height)
    }
    const hero = doc?.querySelector('.hero')
    return {
      docScrollHeight: document.documentElement.scrollHeight,
      hostScrollHeight: host?.scrollHeight ?? 0,
      iframeScrollHeight: doc?.documentElement.scrollHeight ?? 0,
      heroHeight: hero ? Math.round(hero.getBoundingClientRect().height) : 0,
      largestImage: Math.round(largest),
      imageCount: images.length,
    }
  })
}

async function expectBoundedPreview(page: Page) {
  await expect(page.getByRole('region', { name: 'Preview' })).toBeVisible({ timeout: 20_000 })
  await expect.poll(async () => (await previewBounds(page)).iframeScrollHeight, { timeout: 20_000 }).toBeGreaterThan(400)
  // Give the resize loop a moment to run if viewport units were left unpinned.
  await page.waitForTimeout(1500)
  const first = await previewBounds(page)
  await page.waitForTimeout(800)
  const second = await previewBounds(page)
  expect(second.iframeScrollHeight, JSON.stringify({ first, second })).toBeLessThan(8_000)
  expect(Math.abs(second.iframeScrollHeight - first.iframeScrollHeight), JSON.stringify({ first, second })).toBeLessThan(80)
  expect(second.heroHeight, JSON.stringify(second)).toBeLessThan(1_200)
  expect(second.largestImage, JSON.stringify(second)).toBeLessThan(1_400)
  expect(second.docScrollHeight, JSON.stringify(second)).toBeLessThan(1_600)
  expect(second.hostScrollHeight, JSON.stringify(second)).toBeLessThan(8_000)
  expect(second.imageCount).toBeGreaterThan(0)
}

test('menu and footer editors keep photo preview images and page height bounded', async ({ page }) => {
  test.setTimeout(180_000)
  await signIn(page)
  const stamp = `${Date.now().toString(36)}`
  const mediaId = await uploadPhoto(page, stamp)

  const owned = await createOwnedPage(page, test.info(), {
    label: 'Site part preview',
    blocks: [{
      type: 'Hero',
      props: {
        heading: 'Full height photo hero',
        subheading: 'The site-part preview must keep this hero the size of a screen.',
        layout: 'cover',
        size: 'full',
        image: { media: mediaId, alt: 'A studio photograph.' },
      },
    }],
  })
  await apiJson(page, 'POST', `/api/v1/pages/${owned.id}/publish`, {})
  await expect.poll(async () => {
    const got = await apiJson(page, 'GET', `/api/v1/pages/${owned.id}`)
    return (got.page as { workflowState?: string } | undefined)?.workflowState ?? 'missing'
  }, { timeout: 45_000 }).toBe('published')

  const parts = await apiJson(page, 'GET', '/api/v1/site-parts')
  const items = (parts.items as { id: string; kind: string; key: string }[]) ?? []
  const menu = items.find((item) => item.kind === 'menu' && item.key === 'main')
  const header = items.find((item) => item.kind === 'header')
  const footer = items.find((item) => item.kind === 'footer')
  expect(menu?.id && header?.id && footer?.id, JSON.stringify(items)).toBeTruthy()

  const headerDetail = await apiJson(page, 'GET', `/api/v1/site-parts/${header!.id}`)
  const menuDetail = await apiJson(page, 'GET', `/api/v1/site-parts/${menu!.id}`)
  const headerDoc = { ...(headerDetail.doc as Record<string, unknown>), style: 'mega', menuKey: 'main' }
  const menuDoc = menuDetail.doc as { schemaVersion: number; items: Record<string, unknown>[] }
  const nextMenu = {
    ...menuDoc,
    items: [
      {
        id: 'b_e2epreview',
        label: 'Work',
        target: { type: 'page', pageId: owned.id },
        children: [{
          id: 'b_e2etile01',
          label: 'Studio photo',
          target: { type: 'page', pageId: owned.id },
          featured: true,
          image: { media: mediaId, alt: 'A studio photograph.' },
        }],
      },
      ...menuDoc.items.filter((item) => item.id !== 'b_e2epreview'),
    ].slice(0, 12),
  }

  try {
    await apiJson(page, 'POST', `/api/v1/site-parts/${header!.id}/ops`, {
      base_revision: headerDetail.revision,
      reason: 'Mega menu so photo tiles show in the preview',
      ops: [{ op: 'replace', doc: headerDoc }],
    })
    await apiJson(page, 'POST', `/api/v1/site-parts/${menu!.id}/ops`, {
      base_revision: menuDetail.revision,
      reason: 'Photo menu tile for the site-part preview size check',
      ops: [{ op: 'replace', doc: nextMenu }],
    })

    await page.goto(`/site-parts/${menu!.id}`)
    await expect(page.getByRole('heading', { name: 'Main menu', level: 1 })).toBeVisible({ timeout: 20_000 })
    const previewOn = page.getByRole('combobox', { name: 'Preview on' })
    if (await previewOn.count()) await previewOn.selectOption(owned.id)
    await expect(page.locator('aside img').first()).toBeVisible({ timeout: 20_000 })
    await expectBoundedPreview(page)

    await page.goto(`/site-parts/${footer!.id}`)
    await expect(page.getByRole('heading', { name: 'Footer', level: 1 })).toBeVisible({ timeout: 20_000 })
    const footerPreviewOn = page.getByRole('combobox', { name: 'Preview on' })
    if (await footerPreviewOn.count()) await footerPreviewOn.selectOption(owned.id)
    await expectBoundedPreview(page)
  } finally {
    const headerNow = await apiJson(page, 'GET', `/api/v1/site-parts/${header!.id}`)
    await apiJson(page, 'POST', `/api/v1/site-parts/${header!.id}/ops`, {
      base_revision: headerNow.revision,
      reason: 'Restore the header after the site-part preview size check',
      ops: [{ op: 'replace', doc: headerDetail.doc }],
    })
    const menuNow = await apiJson(page, 'GET', `/api/v1/site-parts/${menu!.id}`)
    await apiJson(page, 'POST', `/api/v1/site-parts/${menu!.id}/ops`, {
      base_revision: menuNow.revision,
      reason: 'Restore the menu after the site-part preview size check',
      ops: [{ op: 'replace', doc: menuDetail.doc }],
    })
  }
})
