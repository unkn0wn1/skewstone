import { expect, test, type Page } from 'playwright/test'
import { openOwnedEditor } from './owned-page'
import { ButtonGroup } from '../../shared/blocks/library'
import { defaultBrandDoc } from '../../shared/brand'
import { emptyPageDoc } from '../../shared/page'
import { renderPageHtml, type SiteRenderContext } from '../../server/services/render'
import { SECTION_CASES, SECTION_RENDER } from '../fixtures/sections-default/cases'

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

async function rendered(theme: 'default' | 'showcase') {
  const doc = emptyPageDoc('Help')
  doc.blocks = [{ id: 'b_btngrp', type: 'ButtonGroup', v: 1, props: ButtonGroup.sample as Record<string, unknown> }]
  const site = { ...SECTION_CASES[0]!.site, brand: { ...defaultBrandDoc(), theme } } as SiteRenderContext
  return browserHtml((await renderPageHtml({ ...SECTION_RENDER, doc, site })).html)
}

async function places(page: Page) {
  return page.locator('.btn-row a').evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect()
      return { top: box.top, left: box.left, width: box.width }
    }),
  )
}

test('static button group is a row on a wide screen and a stack on a narrow one, on both themes', async ({ page }) => {
  const html = await rendered('default')
  expect(html).toContain('<a class="btn" href="#donate">Donate</a>')
  expect(html).toContain('<a class="btn-secondary" href="/our-work">Our work</a>')
  expect(html).toContain('@media (max-width:479px)')

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.setContent(html, { waitUntil: 'domcontentloaded' })
  const wide = await places(page)
  expect(wide).toHaveLength(2)
  expect(Math.abs(wide[0]!.top - wide[1]!.top)).toBeLessThan(2)
  expect(wide[1]!.left).toBeGreaterThan(wide[0]!.left + 40)

  await page.setViewportSize({ width: 375, height: 800 })
  const narrow = await places(page)
  expect(narrow[1]!.top).toBeGreaterThan(narrow[0]!.top + 24)

  const showcase = await rendered('showcase')
  expect(showcase).toContain(':where(.cta-band).tone-accent{background:radial-gradient')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.setContent(showcase, { waitUntil: 'domcontentloaded' })
  const themed = await places(page)
  expect(Math.abs(themed[0]!.top - themed[1]!.top)).toBeLessThan(2)
  expect(themed[1]!.left).toBeGreaterThan(themed[0]!.left + 40)

  await page.setViewportSize({ width: 390, height: 800 })
  const themedNarrow = await places(page)
  expect(themedNarrow[1]!.top).toBeGreaterThan(themedNarrow[0]!.top + 24)
})

test('the editor can add a button group', async ({ page }) => {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
  await openOwnedEditor(page, test.info(), { label: 'Button group' })
  await page.getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Button group' }).click()
  await expect(page.getByText('Style').first()).toBeVisible()
  const frames = page.locator('iframe[title="Page preview"]')
  await expect.poll(async () => {
    const count = await frames.count()
    for (let i = 0; i < count; i++) {
      const frame = await frames.nth(i).contentFrame()
      if (!frame) continue
      if ((await frame.locator('.btn-row a.btn-secondary').count()) > 0) return true
    }
    return false
  }, { timeout: 20_000 }).toBe(true)
})
