import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

async function serious(page: Page, include: string): Promise<string> {
  const results = await new AxeBuilder({ page }).include(include).withTags(tags).analyze()
  const blocked = results.violations.filter((violation: Result) => violation.impact === 'serious' || violation.impact === 'critical')
  return blocked.map((violation) => `${violation.id} (${violation.impact}): ${violation.help}`).join('\n')
}

test('the layout picker switches a call to action with mouse and keyboard, undo restores it, and the inspector passes axe', async ({ page }) => {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('link').filter({ has: page.getByRole('heading', { level: 2, name: 'Winter appeal', exact: true }) }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Winter appeal', exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Call to action', exact: true }).click()

  const saved = page.getByTestId('save-status')
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })

  const inspector = page.getByTestId('section-inspector')
  const layout = inspector.getByRole('group', { name: 'Layout', exact: true })
  await expect(layout).toBeVisible()
  const band = layout.getByRole('radio', { name: 'Centred band', exact: true })
  const split = layout.getByRole('radio', { name: 'Split', exact: true })
  const panel = layout.getByRole('radio', { name: 'Inset panel', exact: true })
  await expect(band).toBeChecked()
  const splitLabel = layout.locator('label').filter({ hasText: /^Split$/ })
  await expect(splitLabel.locator('svg')).toHaveCount(1)
  expect(await splitLabel.locator('svg').innerHTML()).toContain('currentColor')
  await expect(splitLabel.locator('span')).toHaveText('Split')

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

  await split.click()
  await expect(split).toBeChecked()
  await expect.poll(() => previewHas('.cta-split'), { timeout: 20_000 }).toBe(true)
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })

  await split.focus()
  await page.keyboard.press('ArrowRight')
  await expect(panel).toBeChecked()
  await expect(panel).toBeFocused()
  const ring = await panel.evaluate((el) => {
    const label = el.closest('label')!
    const style = getComputedStyle(label)
    return { outline: style.outlineStyle, width: parseFloat(style.outlineWidth) }
  })
  expect(ring.outline).not.toBe('none')
  expect(ring.width).toBeGreaterThan(0)
  await expect.poll(() => previewHas('.cta-panel'), { timeout: 20_000 }).toBe(true)
  await expect.poll(() => previewHas('.cta-split'), { timeout: 20_000 }).toBe(false)
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })

  expect(await serious(page, '[data-testid="section-inspector"]'), 'inspector axe').toBe('')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(split).toBeChecked()
  await expect.poll(() => previewHas('.cta-split'), { timeout: 20_000 }).toBe(true)
  await expect.poll(() => previewHas('.cta-panel'), { timeout: 20_000 }).toBe(false)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(band).toBeChecked()
  await expect.poll(() => previewHas('.cta-split'), { timeout: 20_000 }).toBe(false)

  await page.setViewportSize({ width: 390, height: 800 })
  await page.getByTestId('mobile-edit-fields').click()
  const mobile = page.getByTestId('mobile-section-fields')
  const narrow = mobile.getByRole('group', { name: 'Layout', exact: true })
  await expect(narrow.getByRole('radio', { name: 'Centred band', exact: true })).toBeVisible()
  await expect(narrow.getByText('Split', { exact: true })).toBeVisible()
  await expect(narrow.getByText('Inset panel', { exact: true })).toBeVisible()
  const fit = await narrow.evaluate((el) => {
    const parent = el.parentElement!.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    return {
      scroll: el.scrollWidth - el.clientWidth,
      right: box.right,
      parentRight: parent.right,
      doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  expect(fit.scroll).toBeLessThanOrEqual(1)
  expect(fit.right).toBeLessThanOrEqual(fit.parentRight + 1)
  expect(fit.doc).toBeLessThanOrEqual(1)

  await narrow.getByRole('radio', { name: 'Split', exact: true }).click()
  await expect.poll(() => previewHas('.cta-split'), { timeout: 20_000 }).toBe(true)
  expect(await serious(page, '[data-testid="mobile-section-fields"]'), 'narrow inspector axe').toBe('')
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewHas('.cta-split'), { timeout: 20_000 }).toBe(false)
})
