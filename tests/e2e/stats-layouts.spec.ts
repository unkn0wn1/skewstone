import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'
import { defaultBrandDoc } from '../../shared/brand'
import { emptyPageDoc } from '../../shared/page'
import { renderPageHtml, type SiteRenderContext } from '../../server/services/render'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

function renderHtml(layout: 'boxes' | 'plain' | 'band', theme: 'default' | 'showcase'): Promise<string> {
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
    media: {},
    mediaComplete: true,
    embeds: {},
    brand: { ...defaultBrandDoc(), theme },
  }
  const doc = emptyPageDoc('Appeal')
  doc.blocks = [{
    id: 'b_statsopen',
    type: 'Stats',
    v: 1,
    props: {
      heading: 'This year so far',
      layout,
      items: [
        { value: '1,000+', label: 'animals treated each month' },
        { value: '48', label: 'volunteers on the rota' },
        { value: '12', label: 'years of rescue' },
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

test('numbers layouts pass axe on both themes and the band keeps accent ink', async ({ page }) => {
  for (const theme of ['default', 'showcase'] as const) {
    for (const layout of ['boxes', 'plain', 'band'] as const) {
      const html = browserHtml(await renderHtml(layout, theme))
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.setContent(html, { waitUntil: 'load' })
      await check(page, `${theme} ${layout}`)

      const order = await page.locator('.stats > div').first().evaluate((el) => {
        const value = el.querySelector('.stat-value')!
        const label = el.querySelector('.stat-label')!
        return {
          classes: [...el.children].map((child) => child.className),
          valueTop: value.getBoundingClientRect().top,
          labelTop: label.getBoundingClientRect().top,
        }
      })
      expect(order.classes, `${theme} ${layout} reading order`).toEqual(['stat-value', 'stat-label'])
      expect(order.valueTop, `${theme} ${layout} value above label`).toBeLessThan(order.labelTop)
    }

    const plain = browserHtml(await renderHtml('plain', theme))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(plain, { waitUntil: 'load' })
    const wide = await page.locator('.stats-plain .stats-rule').first().evaluate((el) => {
      const style = getComputedStyle(el)
      return { left: style.borderLeftWidth, top: style.borderTopWidth, fill: getComputedStyle(el).backgroundColor }
    })
    expect(wide.left, `${theme} plain rule`).toBe('1px')
    expect(wide.top, `${theme} plain rule`).toBe('0px')
    expect(wide.fill, `${theme} plain fill`).toBe('rgba(0, 0, 0, 0)')

    await page.setViewportSize({ width: 390, height: 800 })
    const narrow = await page.locator('.stats-plain').evaluate((el) => {
      const rule = el.querySelector('.stats-rule')!
      const style = getComputedStyle(rule)
      return {
        columns: getComputedStyle(el.querySelector('.stats')!).gridTemplateColumns,
        left: style.borderLeftWidth,
        top: style.borderTopWidth,
      }
    })
    expect(narrow.columns.split(' ').length, `${theme} plain stacks`).toBe(1)
    expect(narrow.top, `${theme} plain stacks`).toBe('1px')
    // Showcase's own `.stats > div + div` rule is (0, 1, 2), above this sheet's cap, so its left rule stays.
    if (theme === 'default') expect(narrow.left, 'default plain stacks').toBe('0px')

    const band = browserHtml(await renderHtml('band', theme))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(band, { waitUntil: 'load' })
    const ink = await page.locator('.stats-band').evaluate((el) => {
      const section = getComputedStyle(el)
      const value = getComputedStyle(el.querySelector('.stat-value')!).color
      const label = getComputedStyle(el.querySelector('.stat-label')!).color
      return { background: section.backgroundColor, color: section.color, value, label }
    })
    expect(ink.value, `${theme} band value`).toBe(ink.color)
    expect(ink.label, `${theme} band label`).toBe(ink.color)
    expect(ink.background, `${theme} band fill`).not.toBe('rgba(0, 0, 0, 0)')
    expect(ink.background, `${theme} band contrast`).not.toBe(ink.color)
  }
})

test('the editor can add numbers, change the layout, and undo it', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Numbers', exact: true }).click()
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
  await expect.poll(() => previewHas('.stats-plain'), { timeout: 20_000 }).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.stats-plain'), { timeout: 20_000 }).toBe(false)
})
