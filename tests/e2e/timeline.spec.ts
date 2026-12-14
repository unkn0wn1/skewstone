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

function renderHtml(layout: 'steps' | 'milestones' | 'agenda', theme: 'default' | 'showcase'): Promise<string> {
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
  const doc = emptyPageDoc('Visit')
  const items = layout === 'agenda'
    ? [
        { when: '09:30', title: 'Doors', text: 'The hall opens.', link: { label: 'Tickets', href: '/tickets' } },
        { when: '10:00', title: 'Talk', text: 'A short introduction.' },
        { when: '11:30', title: 'Close', text: 'The hall clears.' },
      ]
    : [
        { when: layout === 'milestones' ? '2014' : 'Day one', title: 'Get in touch', text: 'Tell us what you need.', link: { label: 'Write to us', href: '/contact' } },
        { title: 'We reply', text: 'You hear back with the next step.' },
        { when: layout === 'milestones' ? '2019' : 'The week after', title: 'We meet', text: 'We agree what happens next.' },
      ]
  doc.blocks = [{
    id: 'b_timeline',
    type: 'Timeline',
    v: 1,
    props: { heading: layout === 'agenda' ? 'The day' : 'How it works', layout, items },
  }]
  return renderPageHtml({ doc, pageId: 'pg_visit', versionId: 'ver_1', path: '/', site }).then((rendered) => rendered.html)
}

async function check(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(tags).analyze()
  const blocked = results.violations.filter((violation: Result) => violation.impact === 'serious' || violation.impact === 'critical')
  const detail = blocked.map((violation) => `${violation.id} (${violation.impact}): ${violation.help}`).join('\n')
  expect(detail, `${label} serious/critical axe violations`).toBe('')
}

test('timeline layouts pass axe on both themes and the number is not a CSS counter', async ({ page }) => {
  for (const theme of ['default', 'showcase'] as const) {
    for (const layout of ['steps', 'milestones', 'agenda'] as const) {
      const html = browserHtml(await renderHtml(layout, theme))
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.setContent(html, { waitUntil: 'load' })
      await check(page, `${theme} ${layout}`)
    }

    const steps = browserHtml(await renderHtml('steps', theme))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(steps, { waitUntil: 'load' })
    const numbered = await page.locator('.timeline-steps').evaluate((section) => {
      const list = section.querySelector('ol')!
      const marks = [...section.querySelectorAll('.timeline-mark')]
      const before = getComputedStyle(section.querySelector('li')!, '::before').content
      const rule = getComputedStyle(section.querySelector('li')!)
      return {
        tag: list.tagName,
        listStyle: getComputedStyle(list).listStyleType,
        numbers: marks.map((mark) => mark.textContent),
        hidden: marks.every((mark) => mark.getAttribute('aria-hidden') === 'true'),
        before,
        border: rule.borderLeftWidth,
        ink: getComputedStyle(marks[0]!).color,
        fill: getComputedStyle(marks[0]!).backgroundColor,
      }
    })
    expect(numbered.tag, `${theme} steps`).toBe('OL')
    expect(numbered.listStyle, `${theme} steps`).toBe('none')
    expect(numbered.numbers, `${theme} steps`).toEqual(['1', '2', '3'])
    expect(numbered.hidden, `${theme} steps`).toBe(true)
    expect(numbered.before, `${theme} steps`).toBe('none')
    expect(numbered.border, `${theme} steps`).toBe('2px')
    expect(numbered.fill, `${theme} steps`).not.toBe('rgba(0, 0, 0, 0)')
    expect(numbered.ink, `${theme} steps contrast`).not.toBe(numbered.fill)

    await page.setViewportSize({ width: 390, height: 800 })
    const narrow = await page.locator('.timeline-steps ol').evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(' ').length)
    expect(narrow, `${theme} steps stay one column`).toBe(1)

    const miles = browserHtml(await renderHtml('milestones', theme))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(miles, { waitUntil: 'load' })
    const line = await page.locator('.timeline-milestones .timeline-mark').first().evaluate((mark) => {
      const box = mark.getBoundingClientRect()
      return { text: mark.textContent, width: box.width, hidden: mark.getAttribute('aria-hidden') }
    })
    expect(line.text, `${theme} milestones`).toBe('')
    expect(line.hidden, `${theme} milestones`).toBe('true')
    expect(line.width, `${theme} milestones dot`).toBeLessThan(20)

    const agenda = browserHtml(await renderHtml('agenda', theme))
    await page.setContent(agenda, { waitUntil: 'load' })
    const rows = await page.locator('.timeline-agenda').evaluate((section) => {
      const head = section.querySelector('.sk-head')!
      const title = head.querySelector('h3')!
      const when = head.querySelector('.eyebrow')!
      return {
        rules: section.querySelectorAll('.sk-rules').length,
        marks: section.querySelectorAll('.timeline-mark').length,
        title: title.textContent,
        when: when.textContent,
        titleLeft: title.getBoundingClientRect().left,
        whenLeft: when.getBoundingClientRect().left,
      }
    })
    expect(rows.marks, `${theme} agenda`).toBe(0)
    expect(rows.rules, `${theme} agenda`).toBe(2)
    expect(rows.title, `${theme} agenda`).toBe('Doors')
    expect(rows.when, `${theme} agenda`).toBe('09:30')
    expect(rows.titleLeft, `${theme} agenda title before time`).toBeLessThan(rows.whenLeft)
  }
})

test('the editor can add a timeline, change the layout, and undo it', async ({ page }) => {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('link').filter({ has: page.getByRole('heading', { level: 2, name: 'Winter appeal', exact: true }) }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Winter appeal', exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Timeline', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Layout', exact: true })).toBeVisible()
  await page.getByRole('group', { name: 'Layout', exact: true }).getByRole('radio', { name: 'Milestones', exact: true }).click()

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
  await expect.poll(() => previewHas('.timeline-milestones'), { timeout: 20_000 }).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.timeline-milestones'), { timeout: 20_000 }).toBe(false)
})
