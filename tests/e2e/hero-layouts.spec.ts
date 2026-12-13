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

function renderHtml(layout: 'split' | 'text', theme: 'default' | 'showcase'): Promise<string> {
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
  const doc = emptyPageDoc('Appeal')
  doc.blocks = [{
    id: 'b_heroopen1',
    type: 'Hero',
    v: 1,
    props: {
      layout,
      tone: 'accent',
      heading: 'Keep them warm this winter',
      subheading: 'Your gift pays for blankets, food and treatment.',
      eyebrow: 'This season',
      ...(layout === 'split' ? { image: { media: SAMPLE_MEDIA_ID, alt: 'A rescued puppy wrapped in a blanket' } } : {}),
      cta: { label: 'Donate now', href: '#donate' },
      secondary: { label: 'Our work', href: '/our-work' },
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

test('split and text heroes lay out on both themes', async ({ page }) => {
  await page.route('**/media/**', (route) => {
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"/>' })
  })

  for (const theme of ['default', 'showcase'] as const) {
    const split = browserHtml(await renderHtml('split', theme))
    expect(split).toContain('fetchpriority="high"')
    expect(split).toContain('rel="preload"')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.setContent(split, { waitUntil: 'load' })
    const desktop = await page.evaluate(() => {
      const copy = document.querySelector('.hero-copy')!.getBoundingClientRect()
      const photo = document.querySelector('.hero-photo')!.getBoundingClientRect()
      const section = document.querySelector('.hero-accent')!
      const cs = getComputedStyle(section)
      const probe = document.createElement('div')
      probe.style.background = 'var(--accent)'
      probe.style.color = 'var(--accent-ink)'
      document.body.appendChild(probe)
      const probeStyle = getComputedStyle(probe)
      return {
        sideBySide: photo.left >= copy.right - 1 && photo.top < copy.bottom && copy.top < photo.bottom,
        background: cs.backgroundColor,
        color: cs.color,
        accent: probeStyle.backgroundColor,
        ink: probeStyle.color,
        heading: document.querySelector('h1')?.textContent ?? '',
      }
    })
    expect(desktop.sideBySide, theme).toBe(true)
    expect(desktop.background, theme).toBe(desktop.accent)
    expect(desktop.color, theme).toBe(desktop.ink)
    expect(desktop.heading).toBe('Keep them warm this winter')
    await check(page, `${theme} split`)

    await page.setViewportSize({ width: 375, height: 812 })
    const stacked = await page.evaluate(() => {
      const copy = document.querySelector('.hero-copy')!.getBoundingClientRect()
      const photo = document.querySelector('.hero-photo')!.getBoundingClientRect()
      return photo.top >= copy.bottom - 1
    })
    expect(stacked, theme).toBe(true)

    const text = browserHtml(await renderHtml('text', theme))
    expect(text).not.toContain('<img')
    expect(text).not.toContain('rel="preload"')
    await page.setContent(text, { waitUntil: 'load' })
    await expect(page.getByRole('heading', { level: 1, name: 'Keep them warm this winter' })).toBeVisible()
    expect(await page.locator('img').count()).toBe(0)
    await check(page, `${theme} text`)
  }
})
