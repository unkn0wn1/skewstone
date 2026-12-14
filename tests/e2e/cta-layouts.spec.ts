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

function renderHtml(layout: 'band' | 'split' | 'panel', theme: 'default' | 'showcase', withDark = false): Promise<string> {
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
  doc.blocks = []
  if (withDark) {
    doc.blocks.push({
      id: 'b_darkline',
      type: 'Quote',
      v: 1,
      props: { text: 'A line from a volunteer.', attribution: 'A volunteer', background: 'dark' },
    })
  }
  doc.blocks.push({
    id: 'b_ctaopen',
    type: 'CallToAction',
    v: 1,
    props: {
      heading: 'Help us this winter',
      text: 'Every blanket and meal is paid for by people like you.',
      button: { label: 'Donate', href: '#donate' },
      layout,
      tone: 'accent',
    },
  })
  return renderPageHtml({ doc, pageId: 'pg_appeal', versionId: 'ver_1', path: '/', site }).then((rendered) => rendered.html)
}

async function check(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(tags).analyze()
  const blocked = results.violations.filter((violation: Result) => violation.impact === 'serious' || violation.impact === 'critical')
  const detail = blocked.map((violation) => `${violation.id} (${violation.impact}): ${violation.help}`).join('\n')
  expect(detail, `${label} serious/critical axe violations`).toBe('')
}

test('call to action layouts pass axe on both themes and keep the button and the heading', async ({ page }) => {
  for (const theme of ['default', 'showcase'] as const) {
    for (const layout of ['band', 'split', 'panel'] as const) {
      const html = browserHtml(await renderHtml(layout, theme))
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.setContent(html, { waitUntil: 'load' })
      await check(page, `${theme} ${layout}`)

      const section = page.locator(layout === 'band' ? '.cta-band' : `.cta-${layout}`)
      const shape = await section.evaluate((el) => {
        const heading = el.querySelector('h2')
        const button = el.querySelector('a.btn') as HTMLElement | null
        const card = el.querySelector('.wrap') as HTMLElement | null
        return {
          headingTag: heading?.tagName ?? '',
          otherHeading: el.querySelector('h1, h3, h4') !== null,
          minHeight: button ? getComputedStyle(button).minHeight : '',
          buttonTop: button?.getBoundingClientRect().top ?? 0,
          headingTop: heading?.getBoundingClientRect().top ?? 0,
          headingRight: heading?.getBoundingClientRect().right ?? 0,
          buttonLeft: button?.getBoundingClientRect().left ?? 0,
          sectionWidth: el.getBoundingClientRect().width,
          cardWidth: card?.getBoundingClientRect().width ?? 0,
          sectionBg: getComputedStyle(el).backgroundColor,
          cardBg: card ? getComputedStyle(card).backgroundColor : '',
          cardBorder: card ? getComputedStyle(card).borderTopWidth : '',
          buttonColor: button ? getComputedStyle(button).color : '',
          sectionColor: getComputedStyle(el).color,
        }
      })
      expect(shape.headingTag, `${theme} ${layout} heading`).toBe('H2')
      expect(shape.otherHeading, `${theme} ${layout} heading level`).toBe(false)
      expect(shape.headingTop, `${theme} ${layout} heading before button`).toBeLessThanOrEqual(shape.buttonTop)
      expect(parseFloat(shape.minHeight), `${theme} ${layout} target`).toBeGreaterThanOrEqual(48)
      if (layout !== 'band') expect(shape.minHeight, `${theme} ${layout} target`).toBe('48px')

      if (layout === 'split') {
        expect(shape.buttonLeft, `${theme} split button`).toBeGreaterThan(shape.headingRight)
        expect(shape.sectionBg, `${theme} split fill`).not.toBe('rgba(0, 0, 0, 0)')
        expect(shape.buttonColor, `${theme} split button ink`).not.toBe(shape.sectionColor)
      }
      if (layout === 'panel') {
        expect(shape.cardWidth, `${theme} panel inset`).toBeLessThan(shape.sectionWidth)
        expect(shape.sectionBg, `${theme} panel page`).toBe('rgba(0, 0, 0, 0)')
        expect(shape.cardBg, `${theme} panel card`).not.toBe('rgba(0, 0, 0, 0)')
        expect(shape.cardBg, `${theme} panel card`).not.toBe(shape.sectionColor)
        expect(shape.cardBorder, `${theme} panel edge`).toBe('1px')
      }
    }

    const stacked = browserHtml(await renderHtml('split', theme))
    await page.setViewportSize({ width: 390, height: 800 })
    await page.setContent(stacked, { waitUntil: 'load' })
    const narrow = await page.locator('.cta-split').evaluate((el) => {
      const heading = el.querySelector('h2')!.getBoundingClientRect()
      const button = el.querySelector('a.btn')!.getBoundingClientRect()
      return {
        columns: getComputedStyle(el.querySelector('.wrap')!).gridTemplateColumns,
        buttonTop: button.top,
        headingBottom: heading.bottom,
        minHeight: getComputedStyle(el.querySelector('a.btn')!).minHeight,
        width: getComputedStyle(el.querySelector('a.btn')!).width,
      }
    })
    expect(narrow.columns.split(' ').length, `${theme} split stacks`).toBe(1)
    expect(narrow.buttonTop, `${theme} split stacks`).toBeGreaterThan(narrow.headingBottom)
    expect(narrow.minHeight, `${theme} split stacks`).toBe('48px')
    expect(parseFloat(narrow.width), `${theme} split stacks`).toBeGreaterThan(200)
  }

  const besideDark = browserHtml(await renderHtml('panel', 'default', true))
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.setContent(besideDark, { waitUntil: 'load' })
  // Accent ink is the same cream as the dark section's flipped text, so comparing those colours
  // does not show inheritance. The dark sheet only rewrites variables on .bg-dark.
  const tones = await page.evaluate(() => {
    const read = (el: Element, name: string) => getComputedStyle(el).getPropertyValue(name).trim()
    const dark = document.querySelector('.bg-dark')!
    const panel = document.querySelector('.cta-panel')!
    const card = panel.querySelector('.wrap')!
    return {
      inside: dark.contains(panel),
      panelInk: read(panel, '--ink'),
      darkInk: read(dark, '--ink'),
      panelPaper: read(panel, '--paper'),
      darkPaper: read(dark, '--paper'),
      sectionBg: getComputedStyle(panel).backgroundColor,
      cardBg: getComputedStyle(card).backgroundColor,
      darkBg: getComputedStyle(dark).backgroundColor,
    }
  })
  expect(tones.inside).toBe(false)
  expect(tones.panelInk).not.toBe(tones.darkInk)
  expect(tones.panelPaper).not.toBe(tones.darkPaper)
  expect(tones.sectionBg).toBe('rgba(0, 0, 0, 0)')
  expect(tones.cardBg).not.toBe(tones.darkBg)
})

test('the editor can switch a call to action layout and undo it', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Call to action', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Layout', exact: true })).toBeVisible()
  await page.getByRole('group', { name: 'Layout', exact: true }).getByRole('radio', { name: 'Split', exact: true }).click()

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
  await expect.poll(() => previewHas('.cta-split'), { timeout: 20_000 }).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.cta-split'), { timeout: 20_000 }).toBe(false)
})
