import { expect, test } from 'playwright/test'
import sharp from 'sharp'
import { SAMPLE_MEDIA_ID } from '../../shared/blocks/library'
import { emptyPageDoc } from '../../shared/page'
import { renderPageHtml, type MediaCatalogEntry, type SiteRenderContext } from '../../server/services/render'

const SIZES = '(min-width: 1160px) 364px, (min-width: 1024px) 33vw, (min-width: 700px) 50vw, 100vw'

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

async function renderHtml(): Promise<string> {
  const media: MediaCatalogEntry = {
    id: SAMPLE_MEDIA_ID,
    width: 640,
    height: 200,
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
  }
  const doc = emptyPageDoc('Partners')
  doc.blocks = [{
    id: 'b_logos01',
    type: 'LogoCloud',
    v: 1,
    props: {
      heading: 'Our partners',
      greyscale: true,
      logos: [
        { logo: { media: SAMPLE_MEDIA_ID, alt: 'Northwind Rescue' } },
        { logo: { media: SAMPLE_MEDIA_ID, alt: 'Harbour Animal Hospital' }, href: 'https://example.org/harbour' },
        { logo: { media: SAMPLE_MEDIA_ID, alt: 'River Clinic' } },
        { logo: { media: SAMPLE_MEDIA_ID, alt: 'Field Kitchen' } },
        { logo: { media: SAMPLE_MEDIA_ID, alt: 'Night Shelter' } },
        { logo: { media: SAMPLE_MEDIA_ID, alt: 'City Foster' } },
      ],
    },
  }]
  const rendered = await renderPageHtml({ doc, pageId: 'pg_logos', versionId: 'ver_1', path: '/partners', site })
  return rendered.html
}

async function logoSrc(): Promise<string> {
  const buf = await sharp({ create: { width: 640, height: 200, channels: 3, background: { r: 30, g: 90, b: 140 } } }).webp().toBuffer()
  return `data:image/webp;base64,${buf.toString('base64')}`
}

test('logo cloud lays out at desktop and mobile widths', async ({ page }) => {
  const html = browserHtml(await renderHtml())
  const src = await logoSrc()
  expect(html).toContain(`sizes="${SIZES}"`)
  expect(html).toContain('width="640"')
  expect(html).toContain('height="200"')
  expect(html).not.toContain('<script')

  async function at(width: number) {
    await page.setViewportSize({ width, height: 900 })
    await page.setContent(html, { waitUntil: 'domcontentloaded' })
    await page.evaluate((logo) => {
      document.querySelectorAll('.logo-cloud img').forEach((node) => {
        const picture = node.closest('picture')
        picture?.querySelectorAll('source').forEach((source) => source.remove())
        if (node instanceof HTMLImageElement) {
          node.srcset = ''
          node.src = logo
        }
      })
    }, src)
    await page.locator('.logo-cloud img').first().evaluate((img: HTMLImageElement) => img.decode())
    const fit = await page.evaluate(() => {
      const list = document.querySelector('.logo-cloud')!
      const img = list.querySelector('img')!
      const picture = list.querySelector('picture')!
      const link = list.querySelector('a')
      const box = img.getBoundingClientRect()
      return {
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
        columns: getComputedStyle(list).gridTemplateColumns.split(' ').filter(Boolean).length,
        filter: getComputedStyle(picture).filter,
        width: box.width,
        height: box.height,
        decoration: link ? getComputedStyle(link).textDecorationLine : '',
      }
    })
    expect(fit.scroll).toBeLessThanOrEqual(fit.client + 1)
    expect(fit.filter).toContain('grayscale')
    expect(fit.decoration).toBe('none')
    expect(fit.height).toBeGreaterThan(32)
    expect(fit.width / fit.height).toBeGreaterThan(2.5)
    expect(fit.width / fit.height).toBeLessThan(4)
    const images = page.locator('.logo-cloud img')
    await expect(images).toHaveCount(6)
    await expect(images.first()).toHaveAttribute('alt', 'Northwind Rescue')
    await expect(images.first()).toHaveAttribute('width', '640')
    await expect(images.first()).toHaveAttribute('height', '200')
    await expect(page.locator('.logo-cloud a')).toHaveCount(1)
    await expect(page.locator('.logo-cloud a')).toHaveAttribute('href', 'https://example.org/harbour')
    return fit.columns
  }

  expect(await at(1280)).toBe(3)
  expect(await at(375)).toBe(1)
})
