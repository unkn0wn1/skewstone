import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'
import { openOwnedEditor } from './owned-page'
import { defaultBrandDoc } from '../../shared/brand'
import { SAMPLE_MEDIA_ID } from '../../shared/blocks/library'
import { emptyPageDoc } from '../../shared/page'
import { renderPageHtml, type MediaCatalogEntry, type SiteRenderContext } from '../../server/services/render'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

function renderHtml(layout: 'cards' | 'plain' | 'overlay' | 'rows', columns: '2' | '4' | undefined, theme: 'default' | 'showcase'): Promise<string> {
  const media: MediaCatalogEntry = {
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
    media: { [SAMPLE_MEDIA_ID]: media },
    mediaComplete: true,
    embeds: {},
    brand: { ...defaultBrandDoc(), theme },
  }
  const photo = { media: SAMPLE_MEDIA_ID, alt: 'A rescued puppy wrapped in a blanket' }
  const doc = emptyPageDoc('Appeal')
  doc.blocks = [{
    id: 'b_cardsopen',
    type: 'CardGrid',
    v: 1,
    props: {
      heading: 'Ways to help',
      layout,
      ...(columns ? { columns } : {}),
      cards: [
        { title: 'Adopt', text: 'Give a rescued animal a home.', image: photo, label: 'Open', link: { label: 'See how', href: '/adopt' } },
        { title: 'Volunteer', text: 'Spend time with animals in our care.', image: photo, label: 'Weekly', link: { label: 'Join us', href: '/volunteer' } },
      ],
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

test('card layouts pass axe on both themes and the columns hold', async ({ page }) => {
  await page.route('**/media/**', (route) => {
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"/>' })
  })

  for (const theme of ['default', 'showcase'] as const) {
    for (const layout of ['cards', 'plain', 'overlay', 'rows'] as const) {
      const html = browserHtml(await renderHtml(layout, layout === 'rows' ? undefined : '2', theme))
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.setContent(html, { waitUntil: 'load' })
      await check(page, `${theme} ${layout}`)
    }

    const four = browserHtml(await renderHtml('cards', '4', theme))
    const two = browserHtml(await renderHtml('cards', '2', theme))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(four, { waitUntil: 'load' })
    const fourCols = await page.locator('.cards').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    expect(fourCols, `${theme} four columns`).toBe(4)
    await page.setContent(two, { waitUntil: 'load' })
    const twoCols = await page.locator('.cards').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    expect(twoCols, `${theme} two columns`).toBe(2)

    const overlay = browserHtml(await renderHtml('overlay', '2', theme))
    await page.setContent(overlay, { waitUntil: 'load' })
    const ink = await page.locator('.cards-overlay .card-body').first().evaluate((el) => {
      const text = getComputedStyle(el.querySelector('h3')!).color
      const css = [...document.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n')
      const rule = css.split('\n').find((line) => line.includes(':where(.cards-overlay) .card-body{') && line.includes('linear-gradient')) ?? ''
      const mixes = [...rule.matchAll(/var\(--ink\)\s+(\d+)%/g)].map((match) => Number(match[1]))
      return { text, image: getComputedStyle(el).backgroundImage, mixes }
    })
    expect(ink.text).toBe('rgb(255, 255, 255)')
    expect(ink.image).toContain('linear-gradient')
    expect(ink.mixes.length).toBeGreaterThan(0)
    for (const mix of ink.mixes) expect(mix).toBeGreaterThanOrEqual(75)
  }
})

test('the editor can add cards, change the layout, and undo it', async ({ page }) => {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
  await openOwnedEditor(page, test.info(), { label: 'Cards' })
  await page.getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Cards', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Layout', exact: true })).toBeVisible()
  await page.getByRole('group', { name: 'Layout', exact: true }).getByRole('radio', { name: 'Plain', exact: true }).click()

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
  await expect.poll(() => previewHas('.cards-plain'), { timeout: 20_000 }).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.cards-plain'), { timeout: 20_000 }).toBe(false)
})
