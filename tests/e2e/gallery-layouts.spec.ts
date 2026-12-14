import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'
import { SAMPLE_MEDIA_ID } from '../../shared/blocks/library'
import { defaultBrandDoc } from '../../shared/brand'
import { emptyPageDoc } from '../../shared/page'
import { renderPageHtml, type SiteRenderContext } from '../../server/services/render'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
const GRID = '(min-width: 1160px) 364px, (min-width: 1024px) 33vw, (min-width: 700px) 50vw, 100vw'

const images = [
  { media: SAMPLE_MEDIA_ID, alt: 'A dog resting after treatment' },
  { media: SAMPLE_MEDIA_ID, alt: 'A puppy in a blanket' },
  { media: SAMPLE_MEDIA_ID, alt: 'A kennel in the morning' },
]

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

function renderHtml(layout: 'grid' | 'mosaic' | 'columns', theme: 'default' | 'showcase'): Promise<string> {
  const site: SiteRenderContext = {
    name: 'Test charity',
    origin: 'https://example.org',
    titlePattern: '{page} | {site}',
    allowIndexing: true,
    defaultSocialImage: null,
    tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
    header: null,
    footer: null,
    banner: null,
    menus: {},
    pagesById: {},
    media: {
      [SAMPLE_MEDIA_ID]: {
        id: SAMPLE_MEDIA_ID,
        width: 1280,
        height: 720,
        alt: null,
        decorative: false,
        status: 'ready',
        kind: 'image',
        mime: 'image/jpeg',
        cropRatios: [],
      },
    },
    mediaComplete: true,
    embeds: {},
    brand: { ...defaultBrandDoc(), theme },
  }
  const doc = emptyPageDoc('Appeal')
  doc.blocks = [{
    id: 'b_galleryopen',
    type: 'Gallery',
    v: 1,
    props: { heading: 'Rescued this month', layout, images },
  }]
  return renderPageHtml({ doc, pageId: 'pg_appeal', versionId: 'ver_1', path: '/', site }).then((rendered) => rendered.html)
}

async function check(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(tags).analyze()
  const blocked = results.violations.filter((violation: Result) => violation.impact === 'serious' || violation.impact === 'critical')
  const detail = blocked.map((violation) => `${violation.id} (${violation.impact}): ${violation.help}`).join('\n')
  expect(detail, `${label} serious/critical axe violations`).toBe('')
}

test('gallery layouts pass axe on both themes, mosaic spans, and columns keep their shape', async ({ page }) => {
  for (const theme of ['default', 'showcase'] as const) {
    for (const layout of ['grid', 'mosaic', 'columns'] as const) {
      const html = browserHtml(await renderHtml(layout, theme))
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.setContent(html, { waitUntil: 'load' })
      await check(page, `${theme} ${layout}`)
    }

    const mosaic = browserHtml(await renderHtml('mosaic', theme))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(mosaic, { waitUntil: 'load' })
    const wide = await page.locator('.gallery-mosaic').evaluate((el) => {
      const first = el.firstElementChild as HTMLElement
      const picture = el.querySelector('picture')!
      return {
        span: getComputedStyle(first).gridColumn,
        ratio: getComputedStyle(picture).aspectRatio,
      }
    })
    expect(wide.span, `${theme} mosaic lead`).toContain('span 2')
    expect(wide.ratio, `${theme} mosaic square`).toBe('1 / 1')

    await page.setViewportSize({ width: 390, height: 800 })
    const narrow = await page.locator('.gallery-mosaic > :first-child').evaluate((el) => getComputedStyle(el).gridColumn)
    expect(narrow, `${theme} mosaic stacks`).not.toContain('2')

    const columns = browserHtml(await renderHtml('columns', theme))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(columns, { waitUntil: 'load' })
    const shape = await page.locator('.gallery-columns picture').first().evaluate((el) => {
      const img = el.querySelector('img')!
      const source = el.querySelector('source')!
      return {
        ratio: getComputedStyle(el).aspectRatio,
        fit: getComputedStyle(img).objectFit,
        width: img.getAttribute('width'),
        height: img.getAttribute('height'),
        sizes: source.getAttribute('sizes'),
      }
    })
    expect(shape.ratio, `${theme} columns aspect`).toBe('auto')
    expect(shape.fit, `${theme} columns fit`).not.toBe('cover')
    expect(shape.width, `${theme} columns width`).toBe('1280')
    expect(shape.height, `${theme} columns height`).toBe('720')
    expect(shape.sizes, `${theme} columns sizes`).toBe(GRID)
  }
})

test('the editor can switch a gallery layout and undo it', async ({ page }) => {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  // A page card's name includes its status, and "Winter appeal" is contained in "Winter appeal review", which an earlier spec creates.
  await page.getByRole('link').filter({ has: page.getByRole('heading', { level: 2, name: 'Winter appeal', exact: true }) }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Winter appeal', exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Gallery', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Layout', exact: true })).toBeVisible()
  await page.getByRole('group', { name: 'Layout', exact: true }).getByRole('radio', { name: 'Mosaic', exact: true }).click()

  const frames = page.locator('iframe[title="Page preview"]')
  async function previewHas(selector: string): Promise<boolean> {
    const count = await frames.count()
    for (let i = 0; i < count; i++) {
      const frame = await frames.nth(i).contentFrame()
      if (!frame) continue
      if ((await frame.locator(selector).count()) > 0) return true
    }
    return false
  }
  await expect.poll(() => previewHas('.gallery-mosaic'), { timeout: 20_000 }).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.gallery-mosaic'), { timeout: 20_000 }).toBe(false)
})
