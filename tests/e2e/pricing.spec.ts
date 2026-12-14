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

function renderHtml(layout: 'plans' | 'list', theme: 'default' | 'showcase', items?: Record<string, unknown>[]): Promise<string> {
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
    id: 'b_priceopen',
    type: 'Pricing',
    v: 1,
    props: {
      heading: 'Fees',
      intro: 'Prices as given.',
      layout,
      items: items ?? [
        { name: 'Consultation', price: '£120 including VAT', period: 'an hour', tag: 'First visit', highlight: true, features: ['Written notes'] },
        { name: 'Follow-up', price: '£75 including VAT' },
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

test('pricing passes axe on both themes and the list leader is not text', async ({ page }) => {
  for (const theme of ['default', 'showcase'] as const) {
    for (const layout of ['plans', 'list'] as const) {
      const html = browserHtml(await renderHtml(layout, theme))
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.setContent(html, { waitUntil: 'load' })
      await check(page, `${theme} ${layout}`)

      const order = await page.locator(layout === 'list' ? '.price-row' : '.tier').first().evaluate((el) => {
        const tag = el.querySelector('.eyebrow')!
        const name = el.querySelector('h3')!
        const price = el.querySelector('.tier-amount')!
        return {
          tagTop: tag.getBoundingClientRect().top,
          nameTop: name.getBoundingClientRect().top,
          priceTop: price.getBoundingClientRect().top,
          text: el.textContent ?? '',
        }
      })
      expect(order.tagTop, `${theme} ${layout} tag before name`).toBeLessThanOrEqual(order.nameTop)
      expect(order.nameTop, `${theme} ${layout} name before price`).toBeLessThanOrEqual(order.priceTop)
      expect(order.text, `${theme} ${layout} exact price`).toContain('£120 including VAT')
      expect(order.text, `${theme} ${layout} no invented leader`).not.toContain('...')

      if (layout === 'plans') {
        await page.setViewportSize({ width: 800, height: 900 })
        const pair = await page.locator('.price-plans').evaluate((el) => {
          const style = getComputedStyle(el)
          return { columns: style.gridTemplateColumns.split(' ').filter(Boolean).length, gap: style.gap }
        })
        expect(pair.columns, `${theme} two plans`).toBe(2)
        expect(pair.gap, `${theme} plan gap`).not.toBe('0px')
        const features = await page.locator('.price-features').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length)
        expect(features, `${theme} features stay one column`).toBe(1)
        await page.setViewportSize({ width: 1280, height: 900 })
      }
      if (layout === 'list') {
        const tracks = await page.locator('.price-list').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length)
        expect(tracks, `${theme} price list`).toBe(1)
      }
    }

    const list = browserHtml(await renderHtml('list', theme))
    await page.setContent(list, { waitUntil: 'load' })
    const leader = await page.locator('.price-list h3').first().evaluate((el) => {
      const style = getComputedStyle(el, '::after')
      return { content: style.content, border: style.borderBottomStyle }
    })
    expect(leader.content, `${theme} list leader`).not.toBe('none')
    expect(leader.border, `${theme} list leader`).toBe('dotted')

    const four = browserHtml(await renderHtml('plans', theme, [
      { name: 'Consultation', price: '£120 including VAT' },
      { name: 'Follow-up', price: '£75 including VAT' },
      { name: 'Letter', price: '£40 including VAT' },
      { name: 'Visit', price: '£90 including VAT', tag: 'Most booked', highlight: true },
    ]))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(four, { waitUntil: 'load' })
    const columns = await page.locator('.price-four').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length)
    expect(columns, `${theme} four plans`).toBe(4)
    await page.setViewportSize({ width: 390, height: 800 })
    const stacked = await page.locator('.price-four').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length)
    expect(stacked, `${theme} four plans stack`).toBe(1)
  }
})

test('the editor can add pricing, change the layout, and undo it', async ({ page }) => {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('link').filter({ has: page.getByRole('heading', { level: 2, name: 'Winter appeal', exact: true }) }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Winter appeal', exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Pricing', exact: true }).click()
  const layout = page.getByRole('group', { name: 'Layout', exact: true })
  await expect(layout).toBeVisible()
  await layout.getByRole('radio', { name: 'Price list', exact: true }).click()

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
  await expect.poll(() => previewHas('.price-list'), { timeout: 20_000 }).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.price-list'), { timeout: 20_000 }).toBe(false)
})
