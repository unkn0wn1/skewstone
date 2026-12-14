import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

async function serious(page: Page, include: string): Promise<string> {
  const results = await new AxeBuilder({ page }).include(include).withTags(tags).analyze()
  const blocked = results.violations.filter((violation: Result) => violation.impact === 'serious' || violation.impact === 'critical')
  return blocked.map((violation) => `${violation.id} (${violation.impact}): ${violation.help}`).join('\n')
}

test('New site offers a kit, and the setup wizard first step uses the same form', async ({ page }) => {
  test.setTimeout(60_000)
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.goto('/settings/sites')
  await expect(page.getByRole('heading', { level: 2, name: 'New site' })).toBeVisible()

  const picker = page.getByTestId('kit-picker')
  await expect(picker.getByRole('radio', { name: 'Empty site' })).toBeChecked()
  const lumenvale = page.getByTestId('kit-card-lumenvale')
  await expect(lumenvale.getByTestId('kit-swatch-accent')).toHaveCSS('background-color', 'rgb(11, 93, 115)')
  expect(await serious(page, '[data-testid="kit-picker"]')).toBe('')

  await lumenvale.getByRole('radio').check()
  await page.getByRole('checkbox', { name: 'Include the starter pages' }).uncheck()
  await page.getByLabel('Site name').fill('Harbour Trust')
  const posted = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/sites'))
  await page.getByRole('button', { name: 'Create site' }).click()
  const body = (await posted).postDataJSON() as { name: string; kit: string; content: boolean }
  expect(body).toMatchObject({ name: 'Harbour Trust', kit: 'lumenvale', content: false })
  await expect(page.getByTestId('create-site-error')).toContainText('Multisite is not switched on')

  await page.goto('/setup')
  await expect(page.getByRole('heading', { level: 1, name: 'Setup' })).toBeVisible()
  await expect(page.getByText('Step 1 of 5')).toBeVisible()
  await expect(page.getByTestId('kit-card-riverside').getByRole('radio')).toBeVisible()
})
