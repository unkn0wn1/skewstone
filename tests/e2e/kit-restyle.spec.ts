import { expect, test, type Page } from 'playwright/test'
import { SITE_KITS } from '../../shared/kits'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

function accentField(page: Page) {
  return page.locator('label').filter({ has: page.getByText('Accent', { exact: true }) }).locator('input.font-mono')
}

test('Start from a kit loads the look into the draft, and undo puts it back', async ({ page }) => {
  await signIn(page)
  await page.goto('/brand')
  await expect(page.getByRole('heading', { name: 'Brand and Design' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('save-status')).toHaveText('Saved', { timeout: 15_000 })
  const accent = accentField(page)
  const before = await accent.inputValue()

  await page.getByRole('button', { name: 'Start from a kit' }).click()
  await page.getByRole('radio', { name: /Riverside Community Pantry/ }).check()
  await page.getByTestId('use-kit-look').click()
  await expect(page.getByText('This kit sets layouts for new sections. Sections already on the site stay as they are.')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('save-status')).toHaveText('Saved')
  await expect(accent).toHaveValue(SITE_KITS.riverside.look.brand.tokens.accent)

  await page.getByTestId('undo-kit-look').click()
  await expect(accent).toHaveValue(before, { timeout: 15_000 })
  await expect(page.getByTestId('save-status')).toHaveText('Saved')
})
