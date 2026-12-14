import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'
import { defaultBrandDoc } from '../../shared/brand'
import { emptyPageDoc } from '../../shared/page'
import { richTextFromParagraphs } from '../../shared/richtext'
import { renderPageHtml, type SiteRenderContext } from '../../server/services/render'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

function renderHtml(layout: 'accordion' | 'columns', theme: 'default' | 'showcase'): Promise<string> {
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
    id: 'b_faqcols',
    type: 'FAQ',
    v: 1,
    props: {
      heading: 'Before you give',
      layout,
      items: [
        { question: 'Is my gift tax deductible?', answer: richTextFromParagraphs(['Yes, in the US. We will send a receipt.']) },
        { question: 'Can I give monthly?', answer: richTextFromParagraphs(['Yes. The form has a monthly option.']) },
        { question: 'Where does the money go?', answer: richTextFromParagraphs(['Most of it pays for food, treatment and a place to sleep.']) },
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

test('questions and answers pass axe on both themes, and columns stack on a narrow screen', async ({ page }) => {
  for (const theme of ['default', 'showcase'] as const) {
    for (const layout of ['accordion', 'columns'] as const) {
      const html = browserHtml(await renderHtml(layout, theme))
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.setContent(html, { waitUntil: 'load' })
      await check(page, `${theme} ${layout}`)
    }

    const columns = browserHtml(await renderHtml('columns', theme))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(columns, { waitUntil: 'load' })
    const wide = await page.locator('.faq-columns').evaluate((el) => {
      const first = el.querySelector('div')!
      const question = first.querySelector('dt')!
      const answer = first.querySelector('dd')!
      return {
        columns: getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length,
        width: el.getBoundingClientRect().width,
        margin: getComputedStyle(answer).marginLeft,
        questionTop: question.getBoundingClientRect().top,
        answerTop: answer.getBoundingClientRect().top,
        scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    expect(wide.columns, `${theme} columns`).toBe(2)
    expect(wide.margin, `${theme} answer indent`).toBe('0px')
    expect(wide.questionTop, `${theme} question above answer`).toBeLessThan(wide.answerTop)
    expect(wide.scroll, `${theme} horizontal overflow`).toBeLessThanOrEqual(1)
    expect(wide.width, `${theme} uses the page width`).toBeGreaterThan(900)

    await page.setViewportSize({ width: 390, height: 800 })
    const narrow = await page.locator('.faq-columns').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length)
    expect(narrow, `${theme} columns stack`).toBe(1)

    const accordion = browserHtml(await renderHtml('accordion', theme))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(accordion, { waitUntil: 'load' })
    const closed = await page.locator('.faq').evaluate((el) => ({
      details: el.querySelectorAll('details').length,
      list: el.tagName,
    }))
    expect(closed.list, `${theme} accordion`).toBe('DIV')
    expect(closed.details, `${theme} accordion`).toBe(3)
  }
})

test('the editor can add questions, change the layout, and undo it', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Questions and answers', exact: true }).click()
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
  await expect.poll(() => previewHas('.faq details'), { timeout: 20_000 }).toBe(true)
  await page.getByRole('group', { name: 'Layout', exact: true }).getByRole('radio', { name: 'Columns', exact: true }).click()
  await expect.poll(() => previewHas('.faq-columns'), { timeout: 20_000 }).toBe(true)
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.faq-columns'), { timeout: 20_000 }).toBe(false)
  await expect.poll(() => previewHas('.faq details'), { timeout: 20_000 }).toBe(true)
})
