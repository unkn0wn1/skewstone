import { expect, test } from 'playwright/test'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'

test('operator opens Global from the shell, and old Settings addresses redirect', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })

  await page.getByRole('link', { name: 'Global' }).click()
  await expect(page).toHaveURL(/\/global$/)
  await expect(page.getByRole('heading', { name: 'Global' })).toBeVisible()
  await expect(page.locator('a[href="/global/sites"]')).toBeVisible()

  await page.goto('/settings/sites')
  await expect(page).toHaveURL(/\/global\/sites/)
  await expect(page.getByRole('heading', { name: 'Sites', level: 1 })).toBeVisible()

  await page.goto('/settings/system')
  await expect(page).toHaveURL(/\/global\/system/)
  await expect(page.getByRole('heading', { name: 'System', level: 1 })).toBeVisible()
})

test('operator opens Global, Sign-in', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })

  await page.goto('/global/sign-in')
  await expect(page.getByRole('heading', { name: 'Sign-in', level: 1 })).toBeVisible()
  await expect(page.getByText('Company sign-in with OpenID Connect')).toBeVisible()
})
