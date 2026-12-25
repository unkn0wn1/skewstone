import { expect, test, type Page } from 'playwright/test'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

test('Publisher Mode toggle, persistence, page switcher, Draft/Live, viewports, and PWA manifest', async ({ page }) => {
  // Verify PWA manifest is served with HTTP 200 and standalone display.
  const manifestRes = await page.request.get('/manifest.webmanifest')
  expect(manifestRes.status()).toBe(200)
  const manifest = (await manifestRes.json()) as { display?: string; name?: string }
  expect(manifest.name).toBe('Skewstone')
  expect(manifest.display).toBe('standalone')

  // Sign in (without AI configured, smart default lands in Classic Admin /pages).
  await signIn(page)
  await page.evaluate(() => window.localStorage.removeItem('sb-workspace-mode'))

  // Switch from Classic Admin into Publisher Mode.
  await page.getByTestId('publisher-mode-toggle').click()
  await expect(page).toHaveURL(/\/publisher/, { timeout: 15_000 })
  await expect(page.getByTestId('publisher-chat-pane')).toBeVisible()
  await expect(page.getByTestId('publisher-preview-stage')).toBeVisible()

  // Verify persistence in localStorage and across reload.
  const savedPublisher = await page.evaluate(() => window.localStorage.getItem('sb-workspace-mode'))
  expect(savedPublisher).toBe('publisher')
  await page.reload()
  await expect(page).toHaveURL(/\/publisher/, { timeout: 15_000 })
  await expect(page.getByTestId('publisher-preview-stage')).toBeVisible()

  // Page selector is visible and can switch pages when multiple exist.
  const pageSelect = page.getByTestId('publisher-page-select')
  await expect(pageSelect).toBeVisible({ timeout: 15_000 })
  const options = await pageSelect.locator('option').evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value))
  expect(options.length).toBeGreaterThan(0)
  if (options.length > 1) {
    await pageSelect.selectOption(options[1]!)
    await expect(page).toHaveURL(new RegExp(`page=${options[1]}`))
  }

  // Draft / Live toggle switches preview mode cleanly.
  const stage = page.getByTestId('publisher-preview-stage')
  await expect(stage).toHaveAttribute('data-preview-mode', 'draft')
  await page.getByTestId('publisher-preview-mode').getByRole('button', { name: 'Live' }).click()
  await expect(stage).toHaveAttribute('data-preview-mode', 'live')
  await page.getByTestId('publisher-preview-mode').getByRole('button', { name: 'Draft' }).click()
  await expect(stage).toHaveAttribute('data-preview-mode', 'draft')

  // Mobile / Tablet / Desktop viewport switcher updates viewport state.
  const viewportBar = page.getByTestId('publisher-viewport')
  await viewportBar.getByRole('button', { name: 'Mobile' }).click()
  await expect(stage).toHaveAttribute('data-viewport', 'mobile')
  await viewportBar.getByRole('button', { name: 'Tablet' }).click()
  await expect(stage).toHaveAttribute('data-viewport', 'tablet')
  await viewportBar.getByRole('button', { name: 'Desktop' }).click()
  await expect(stage).toHaveAttribute('data-viewport', 'desktop')

  // Switch back to Classic Admin and verify preference updates.
  await page.getByTestId('classic-admin-toggle').click()
  await expect(page).toHaveURL(/\/pages/, { timeout: 15_000 })
  const savedClassic = await page.evaluate(() => window.localStorage.getItem('sb-workspace-mode'))
  expect(savedClassic).toBe('classic')
})
