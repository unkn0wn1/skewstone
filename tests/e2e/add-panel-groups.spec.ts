import { expect, test, type Page } from 'playwright/test'

const CORE_HEADINGS = ['Headers', 'Text', 'Media', 'Lists', 'Calls to action', 'Embeds']

function group(page: Page, name: string) {
  return page.getByTestId('add-group').filter({ hasText: new RegExp(`^\\s*${name}\\b`) })
}

test('the Add panel lists People and proof after the built-in headings, and adding from it undoes', async ({ page }) => {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  // A page card's name includes its status, and "Winter appeal" is contained in "Winter appeal review", which an earlier spec creates.
  await page.getByRole('link').filter({ has: page.getByRole('heading', { level: 2, name: 'Winter appeal', exact: true }) }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Winter appeal', exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Add' }).click()

  const headings = (await page.getByTestId('add-group').locator('summary').allTextContents()).map((text) => text.replace(/\s*\(\d+\)\s*$/, '').trim())
  expect(headings.slice(0, CORE_HEADINGS.length)).toEqual(CORE_HEADINGS)
  const rest = headings.slice(CORE_HEADINGS.length)
  expect(rest).toContain('People and proof')
  expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b)))

  const proof = group(page, 'People and proof')
  await expect(proof.getByRole('button', { name: 'Quote', exact: true })).toBeVisible()
  await expect(proof.getByRole('button', { name: 'Logo cloud', exact: true })).toBeVisible()
  await expect(proof.getByRole('button', { name: 'Team', exact: true })).toBeVisible()
  await expect(proof.getByRole('button', { name: 'Testimonials', exact: true })).toBeVisible()
  await expect(group(page, 'Lists').getByRole('button', { name: 'Numbers', exact: true })).toBeVisible()
  await expect(group(page, 'Lists').getByRole('button', { name: 'Timeline', exact: true })).toBeVisible()
  await expect(group(page, 'Text').getByRole('button', { name: 'Quote', exact: true })).toHaveCount(0)

  const frames = page.locator('iframe[title="Page preview"]')
  async function previewCount(selector: string): Promise<number> {
    let total = 0
    const count = await frames.count()
    for (let i = 0; i < count; i++) {
      const frame = await frames.nth(i).contentFrame()
      if (!frame) continue
      total += await frame.locator(selector).count()
    }
    return total
  }

  const before = await previewCount('.team')
  await proof.getByRole('button', { name: 'Team', exact: true }).click()
  await expect.poll(() => previewCount('.team'), { timeout: 20_000 }).toBeGreaterThan(before)
  await expect(page.getByTestId('save-status')).toHaveText('Saved', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => previewCount('.team'), { timeout: 20_000 }).toBe(before)
  await expect(page.getByTestId('save-status')).toHaveText('Saved', { timeout: 20_000 })
})
