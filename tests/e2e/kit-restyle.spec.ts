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

test('Start from a kit sends the import body and the picture lands in the library', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)
  await page.goto('/brand')
  await expect(page.getByRole('heading', { name: 'Brand and Design' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('save-status')).toHaveText('Saved', { timeout: 15_000 })

  await page.getByRole('button', { name: 'Start from a kit' }).click()
  await page.getByRole('radio', { name: /Riverside Community Pantry/ }).check()
  const posted = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().includes('/api/v1/kits/import'))
  await page.getByTestId('use-kit-look').click()
  const response = await posted
  const text = await response.text()
  expect(response.ok(), text).toBeTruthy()
  expect(response.request().postDataJSON()).toEqual({
    key: 'riverside',
    media: ['logo'],
    reason: 'Imported pictures from a site kit',
  })
  const saved = JSON.parse(text) as { media_ids: Record<string, string> }
  expect(saved.media_ids['@logo']).toMatch(/^med_/)

  await page.goto('/media')
  await page.getByPlaceholder('Search the library').fill('pantry-logo')
  await page.getByRole('button', { name: 'Search' }).click()
  await expect(page.getByText('pantry-logo.png')).toBeVisible({ timeout: 20_000 })
})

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
