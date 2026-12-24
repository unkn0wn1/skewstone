import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

async function serious(page: Page, include: string): Promise<string> {
  const results = await new AxeBuilder({ page }).include(include).withTags(tags).analyze()
  const blocked = results.violations.filter((violation: Result) => violation.impact === 'serious' || violation.impact === 'critical')
  return blocked.map((violation) => `${violation.id} (${violation.impact}): ${violation.help}`).join('\n')
}

test('New site offers a kit', async ({ page }) => {
  test.setTimeout(60_000)
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
  await page.goto('/settings/sites')
  await expect(page).toHaveURL(/\/global\/sites/)
  await expect(page.getByRole('heading', { level: 2, name: 'New site' })).toBeVisible()

  const picker = page.getByTestId('kit-picker')
  await expect(picker.getByRole('radio', { name: 'Empty site' })).toBeChecked()
  const lumenvale = page.getByTestId('kit-card-lumenvale')
  await expect(lumenvale.getByTestId('kit-swatch-accent')).toHaveCSS('background-color', 'rgb(12, 92, 102)')
  expect(await serious(page, '[data-testid="kit-picker"]')).toBe('')

  await lumenvale.getByRole('radio').check()
  await page.getByRole('checkbox', { name: 'Include the starter pages' }).uncheck()
  await page.getByLabel('Site name').fill('Harbour Trust')
  // Answer the create call here so the shared server does not gain a site.
  await page.route('**/api/v1/sites', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    const body = route.request().postDataJSON() as { name: string; kit: string; content: boolean }
    expect(body).toMatchObject({ name: 'Harbour Trust', kit: 'lumenvale', content: false })
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ siteId: 'site_e2e', slug: 'harbour-trust' }) })
  })
  await page.getByRole('button', { name: 'Create site' }).click()
  await expect(page.getByTestId('site-created')).toContainText('Site created')
})
