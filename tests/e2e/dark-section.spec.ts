import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'
import { openOwnedEditor } from './owned-page'
import { defaultBrandDoc } from '../../shared/brand'
import { ButtonGroup, Quote, RichText } from '../../shared/blocks/library'
import { emptyPageDoc } from '../../shared/page'
import { richTextFromParagraphs } from '../../shared/richtext'
import { renderPageHtml, type SiteRenderContext } from '../../server/services/render'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

function renderHtml(theme: 'default' | 'showcase'): Promise<string> {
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
  const content = richTextFromParagraphs(['Every gift reaches a street animal in need.'])
  content.content.push({
    type: 'paragraph',
    content: [
      { type: 'text', text: 'Read ' },
      { type: 'text', text: 'our work', marks: [{ type: 'link', href: '/our-work' }] },
      { type: 'text', text: '.' },
    ],
  })
  doc.blocks = [
    { id: 'b_copy', type: 'RichText', v: 1, props: { ...RichText.sample, content, background: 'dark' } },
    { id: 'b_quote', type: 'Quote', v: 1, props: { ...Quote.sample, background: 'dark' } },
    { id: 'b_buttons', type: 'ButtonGroup', v: 1, props: { ...ButtonGroup.sample, background: 'dark' } },
  ]
  return renderPageHtml({ doc, pageId: 'pg_appeal', versionId: 'ver_1', path: '/', site }).then((rendered) => rendered.html)
}

async function check(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(tags).analyze()
  const blocked = results.violations.filter((violation: Result) => violation.impact === 'serious' || violation.impact === 'critical')
  const detail = blocked.map((violation) => `${violation.id} (${violation.impact}): ${violation.help}`).join('\n')
  expect(detail, `${label} serious/critical axe violations`).toBe('')
}

test('a dark section passes axe on both themes and keeps the swapped colours', async ({ page }) => {
  for (const theme of ['default', 'showcase'] as const) {
    const html = browserHtml(await renderHtml(theme))
    expect(html).toContain('bg-dark')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(html, { waitUntil: 'load' })
    await check(page, theme)
  }

  const html = browserHtml(await renderHtml('default'))
  await page.setContent(html, { waitUntil: 'load' })
  const colours = await page.evaluate(() => {
    const section = document.querySelector('section.bg-dark')
    const heading = section?.querySelector('p')
    const link = section?.querySelector('a') ?? null
    const button = document.querySelector('.btn')
    const secondary = document.querySelector('.btn-secondary')
    const of = (el: Element | null) => (el ? getComputedStyle(el) : null)
    return {
      background: section ? getComputedStyle(section).backgroundColor : '',
      text: heading ? getComputedStyle(heading).color : '',
      link: link ? getComputedStyle(link).color : '',
      linkParent: link?.parentElement ? getComputedStyle(link.parentElement).color : '',
      buttonBg: of(button)?.backgroundColor ?? '',
      buttonFg: of(button)?.color ?? '',
      secondaryBg: of(secondary)?.backgroundColor ?? '',
    }
  })
  expect(colours.background).toBe('rgb(31, 27, 22)')
  expect(colours.text).toBe('rgb(255, 250, 243)')
  expect(colours.link).toBe(colours.linkParent)
  expect(colours.buttonBg).toBe('rgb(181, 71, 29)')
  expect(colours.buttonFg).toBe('rgb(255, 250, 243)')
  expect(colours.secondaryBg).toBe('rgb(46, 42, 37)')
})

test('the editor can set a dark background and undo it', async ({ page }) => {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
  await openOwnedEditor(page, test.info(), { label: 'Dark section' })
  await page.getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Quote', exact: true }).click()
  await expect(page.getByLabel('Background')).toBeVisible()
  await page.getByLabel('Background').selectOption('dark')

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
  await expect.poll(() => previewHas('.bg-dark'), { timeout: 20_000 }).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.bg-dark'), { timeout: 20_000 }).toBe(false)
})
