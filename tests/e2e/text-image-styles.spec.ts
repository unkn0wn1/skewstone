import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'
import { SAMPLE_MEDIA_ID } from '../../shared/blocks/library'
import { defaultBrandDoc } from '../../shared/brand'
import { emptyPageDoc } from '../../shared/page'
import { renderPageHtml, type MediaCatalogEntry, type SiteRenderContext } from '../../server/services/render'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

const photo: MediaCatalogEntry = {
  id: SAMPLE_MEDIA_ID,
  width: 1280,
  height: 720,
  alt: null,
  decorative: false,
  status: 'ready',
  kind: 'image',
  mime: 'image/jpeg',
  cropRatios: [],
}

const copy = {
  type: 'doc' as const,
  content: [
    {
      type: 'paragraph' as const,
      content: [
        { type: 'text' as const, text: 'Blankets, food and treatment. ' },
        { type: 'text' as const, text: 'See how', marks: [{ type: 'link' as const, href: '/how' }] },
      ],
    },
    { type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'A second line sits with the photo.' }] },
  ],
}

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

function renderHtml(
  style: 'contained' | 'bleed' | 'overlap',
  theme: 'default' | 'showcase',
  extra: { layout?: 'image-left' | 'image-right'; background?: 'dark' } = {},
): Promise<string> {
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
    media: { [SAMPLE_MEDIA_ID]: photo },
    mediaComplete: true,
    embeds: {},
    brand: { ...defaultBrandDoc(), theme },
  }
  const doc = emptyPageDoc('Appeal')
  doc.blocks = [{
    id: 'b_textimage',
    type: 'TextAndImage',
    v: 1,
    props: {
      heading: 'How your gift helps',
      content: copy,
      image: { media: SAMPLE_MEDIA_ID, alt: 'A rescued puppy wrapped in a blanket' },
      style,
      layout: extra.layout ?? 'image-right',
      ...(extra.background ? { background: extra.background } : {}),
    },
  }]
  return renderPageHtml({ doc, pageId: 'pg_appeal', versionId: 'ver_1', path: '/', site }).then((rendered) => rendered.html)
}

async function check(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(tags).analyze()
  const blocked = results.violations.filter((violation: Result) => violation.impact === 'serious' || violation.impact === 'critical')
  const detail = blocked.map((violation) => `${violation.id} (${violation.impact}): ${violation.help}`).join('\n')
  expect(detail, `${label} serious/critical axe violations`).toBe('')
}

async function noHorizontalScroll(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, `${label} horizontal scroll`).toBeLessThanOrEqual(0)
}

test('text and image styles pass axe on both themes, and bleed does not scroll', async ({ page }) => {
  for (const theme of ['default', 'showcase'] as const) {
    for (const style of ['contained', 'bleed', 'overlap'] as const) {
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.setContent(browserHtml(await renderHtml(style, theme)), { waitUntil: 'load' })
      await check(page, `${theme} ${style}`)
    }

    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(browserHtml(await renderHtml('overlap', theme, { background: 'dark' })), { waitUntil: 'load' })
    await check(page, `${theme} overlap dark`)

    for (const layout of ['image-right', 'image-left'] as const) {
      for (const width of [1280, 390] as const) {
        await page.setViewportSize({ width, height: 900 })
        await page.setContent(browserHtml(await renderHtml('bleed', theme, { layout })), { waitUntil: 'load' })
        const clip = await page.locator('.split-bleed').evaluate((el) => getComputedStyle(el).overflowX)
        expect(clip, `${theme} ${layout} ${width} clip`).toBe('clip')
        await noHorizontalScroll(page, `${theme} ${layout} ${width}`)
        const edge = await page.locator('.split-bleed img').evaluate((el) => {
          const box = el.getBoundingClientRect()
          return { left: box.left, right: box.right, viewport: document.documentElement.clientWidth }
        })
        if (width === 390) {
          expect(edge.left, `${theme} ${layout} narrow left`).toBeLessThanOrEqual(1)
          expect(edge.right, `${theme} ${layout} narrow right`).toBeGreaterThanOrEqual(edge.viewport - 1)
        } else if (layout === 'image-right') {
          expect(edge.right, `${theme} bleed right`).toBeGreaterThanOrEqual(edge.viewport - 1)
        } else {
          expect(edge.left, `${theme} bleed left`).toBeLessThanOrEqual(1)
        }
      }
    }

    for (const background of [undefined, 'dark'] as const) {
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.setContent(browserHtml(await renderHtml('overlap', theme, background ? { background } : {})), { waitUntil: 'load' })
      const card = await page.locator('.split-overlap .split-copy').evaluate((el) => {
        const probe = document.createElement('div')
        probe.style.background = 'var(--surface)'
        probe.style.color = 'var(--ink)'
        el.appendChild(probe)
        const want = getComputedStyle(probe)
        const got = getComputedStyle(el)
        const result = { background: got.backgroundColor, color: got.color, surface: want.backgroundColor, ink: want.color }
        probe.remove()
        return result
      })
      const where = background === 'dark' ? `${theme} overlap dark card` : `${theme} overlap card`
      expect(card.background, where).toBe(card.surface)
      expect(card.color, where).toBe(card.ink)
      expect(card.background, `${where} fill`).not.toBe('rgba(0, 0, 0, 0)')
    }
  }
})

test('the editor can switch the text and image style, and undo it', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Text and image', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Style', exact: true })).toBeVisible()
  await page.getByRole('group', { name: 'Style', exact: true }).getByRole('radio', { name: 'Full bleed', exact: true }).click()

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
  await expect.poll(() => previewHas('.split-bleed'), { timeout: 20_000 }).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.split-bleed'), { timeout: 20_000 }).toBe(false)
})
