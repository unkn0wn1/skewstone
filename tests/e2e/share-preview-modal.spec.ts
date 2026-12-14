// Share preview, and the other dialogs in the editor bar, open over the page. The bar's backdrop-filter
// used to be the containing block for the in-place dialog, so it was clipped to the bar.
import { expect, test, type Page } from 'playwright/test'
import { openOwnedEditor } from './owned-page'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

async function focusStaysInDialog(page: Page) {
  const inside = () => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') != null)
  await expect.poll(inside).toBe(true)
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab')
    await expect.poll(inside).toBe(true)
  }
  await page.keyboard.press('Shift+Tab')
  await expect.poll(inside).toBe(true)
}

async function openAndAssertModal(page: Page, open: () => Promise<void>, name: RegExp, returnTo: string) {
  await open()
  const dialog = page.getByRole('dialog', { name })
  await expect(dialog).toBeVisible()
  const place = await dialog.evaluate((el) => {
    const overlay = el.parentElement
    const rect = overlay?.getBoundingClientRect()
    return {
      inHeader: el.closest('header') != null,
      parent: overlay?.parentElement?.tagName ?? '',
      width: rect?.width ?? 0,
      height: rect?.height ?? 0,
      dialogWidth: el.getBoundingClientRect().width,
    }
  })
  expect(place.inHeader).toBe(false)
  expect(place.parent).toBe('BODY')
  const viewport = page.viewportSize()
  expect(viewport).toBeTruthy()
  expect(place.width).toBeGreaterThan((viewport?.width ?? 0) - 2)
  expect(place.height).toBeGreaterThan((viewport?.height ?? 0) - 2)
  expect(place.dialogWidth).toBeGreaterThan(240)
  await focusStaysInDialog(page)

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId(returnTo)).toBeFocused()

  await open()
  await expect(dialog).toBeVisible()
  await page.getByTestId('modal-backdrop').click({ position: { x: 4, y: 4 } })
  await expect(dialog).toHaveCount(0)
}

test('share preview and delete open as dialogs over the editor bar', async ({ page }) => {
  await signIn(page)
  await openOwnedEditor(page, test.info(), { label: 'Share dialog' })

  await openAndAssertModal(page, () => page.getByTestId('share-preview').click(), /Share a preview/, 'share-preview')

  await page.setViewportSize({ width: 390, height: 844 })
  await openAndAssertModal(page, () => page.getByTestId('share-preview').click(), /Share a preview/, 'share-preview')

  await page.setViewportSize({ width: 1440, height: 900 })
  await openAndAssertModal(page, () => page.getByTestId('page-delete').click(), /Delete this page/, 'page-delete')
})
