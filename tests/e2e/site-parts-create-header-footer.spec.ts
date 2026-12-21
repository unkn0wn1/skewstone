// A site with no header or footer can add both from Site parts. Uses its own server so the shared e2e site stays intact.
import Database from 'better-sqlite3'
import { expect, test, type Page } from 'playwright/test'
import { ADMIN_EMAIL, PASSWORD, liveSiteDb, startServer, type TestServer } from '../api/server'

function removeHeaderAndFooter(dir: string) {
  const db = new Database(liveSiteDb(dir))
  db.pragma('busy_timeout = 5000')
  db.prepare("DELETE FROM site_parts WHERE kind IN ('header', 'footer')").run()
  db.close()
}

async function signIn(page: Page, base: string) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${base}/login`)
  await page.getByLabel('Email').fill(ADMIN_EMAIL)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

test.describe('create a missing header and footer', () => {
  test.describe.configure({ timeout: 120_000 })
  let server: TestServer | undefined

  test.beforeAll(async () => {
    server = await startServer()
  })

  test.afterAll(async () => {
    await server?.stop()
  })

  test('shows Add header and Add footer, then opens each editor and hides the buttons', async ({ page }) => {
    const base = server!.baseUrl
    await signIn(page, base)
    removeHeaderAndFooter(server!.dir)

    await page.goto(`${base}/site-parts`)
    await expect(page.getByRole('heading', { name: 'Site parts' })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Add header' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add footer' })).toBeVisible()

    await page.getByRole('button', { name: 'Add header' }).click()
    await expect(page).toHaveURL(/\/site-parts\/sp_/, { timeout: 20_000 })
    await expect(page.getByRole('heading', { name: 'Header and top strip', level: 1 })).toBeVisible({ timeout: 20_000 })

    await page.goto(`${base}/site-parts`)
    await expect(page.getByRole('heading', { name: 'Header and top strip', level: 3 })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Add header' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Add footer' })).toBeVisible()

    await page.getByRole('button', { name: 'Add footer' }).click()
    await expect(page).toHaveURL(/\/site-parts\/sp_/, { timeout: 20_000 })
    await expect(page.getByRole('heading', { name: 'Footer', level: 1 })).toBeVisible({ timeout: 20_000 })

    await page.goto(`${base}/site-parts`)
    await expect(page.getByRole('heading', { name: 'Footer', level: 3 })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Add header' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Add footer' })).toHaveCount(0)
  })
})
