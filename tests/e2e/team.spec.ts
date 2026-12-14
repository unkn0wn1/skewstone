import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'
import { defaultBrandDoc } from '../../shared/brand'
import { SAMPLE_MEDIA_ID } from '../../shared/blocks/library'
import { emptyPageDoc } from '../../shared/page'
import { renderPageHtml, type MediaCatalogEntry, type SiteRenderContext } from '../../server/services/render'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

function renderHtml(layout: 'grid' | 'list' | 'names', theme: 'default' | 'showcase'): Promise<string> {
  const media: MediaCatalogEntry = {
    id: SAMPLE_MEDIA_ID,
    width: 640,
    height: 640,
    alt: null,
    decorative: false,
    status: 'ready',
    kind: 'image',
    mime: 'image/jpeg',
    cropRatios: ['1:1'],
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
  const photo = { media: SAMPLE_MEDIA_ID, alt: '' }
  const doc = emptyPageDoc('People')
  doc.blocks = [{
    id: 'b_teamopen',
    type: 'Team',
    v: 1,
    props: {
      heading: 'The team',
      intro: 'The people who keep the doors open.',
      layout,
      people: [
        { name: 'Alex', role: 'Coordinator', bio: 'Opens the door on weekday afternoons.', photo, link: { label: 'Write to Alex', href: 'mailto:alex@example.org' } },
        { name: 'Sam', role: 'Volunteer', bio: 'Packs bags after a delivery.', photo },
      ],
    },
  }]
  return renderPageHtml({ doc, pageId: 'pg_team', versionId: 'ver_1', path: '/', site }).then((rendered) => rendered.html)
}

async function check(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(tags).analyze()
  const blocked = results.violations.filter((violation: Result) => violation.impact === 'serious' || violation.impact === 'critical')
  const detail = blocked.map((violation) => `${violation.id} (${violation.impact}): ${violation.help}`).join('\n')
  expect(detail, `${label} serious/critical axe violations`).toBe('')
}

test('team layouts pass axe on both themes and the columns hold', async ({ page }) => {
  await page.route('**/media/**', (route) => {
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"/>' })
  })

  for (const theme of ['default', 'showcase'] as const) {
    for (const layout of ['grid', 'list', 'names'] as const) {
      const html = browserHtml(await renderHtml(layout, theme))
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.setContent(html, { waitUntil: 'load' })
      await check(page, `${theme} ${layout}`)
      if (layout === 'names') {
        expect(await page.locator('.team-names h3').count()).toBe(0)
        expect(await page.locator('.team-name').count()).toBe(2)
      } else {
        expect(await page.locator('.team h3').count()).toBe(2)
        expect(await page.locator('ul.team').count()).toBe(1)
      }
    }

    const grid = browserHtml(await renderHtml('grid', theme))
    const list = browserHtml(await renderHtml('list', theme))
    const names = browserHtml(await renderHtml('names', theme))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(grid, { waitUntil: 'load' })
    const gridCols = await page.locator('.team').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    expect(gridCols, `${theme} grid`).toBe(3)
    await page.setContent(list, { waitUntil: 'load' })
    const listCols = await page.locator('.team-list').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    expect(listCols, `${theme} list`).toBe(1)
    await page.setContent(names, { waitUntil: 'load' })
    const nameCols = await page.locator('.team-names').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    expect(nameCols, `${theme} names`).toBe(2)
  }
})

test('the editor can add a team, change the layout, and undo it', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Team', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Layout', exact: true })).toBeVisible()
  const saved = page.getByTestId('save-status')
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })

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
  await expect.poll(() => previewHas('.team'), { timeout: 20_000 }).toBe(true)
  await page.getByRole('group', { name: 'Layout', exact: true }).getByRole('radio', { name: 'Names only', exact: true }).click()
  await expect.poll(() => previewHas('.team-names'), { timeout: 20_000 }).toBe(true)
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.team-names'), { timeout: 20_000 }).toBe(false)
  await expect.poll(() => previewHas('.team'), { timeout: 20_000 }).toBe(true)
})
