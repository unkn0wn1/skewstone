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

async function previewFrame(page: Page) {
  const frames = page.locator('iframe[title="Page preview"]')
  const count = await frames.count()
  for (let i = count - 1; i >= 0; i--) {
    const frame = await frames.nth(i).contentFrame()
    if (frame && (await frame.locator('.sk-columns').count()) > 0) return frame
  }
  return null
}

test('the editor adds columns, sets the reading order, and previews the stack and the grid', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)
  await openOwnedEditor(page, test.info(), { label: 'Columns' })
  const saved = page.getByTestId('save-status')

  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Columns', exact: true }).click()
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })
  await expect(page.getByTestId('outline-column-1')).toBeVisible()
  await expect(page.getByTestId('outline-column-2')).toBeVisible()

  await page.getByTestId('column-add-1').click()
  await expect(page.getByRole('button', { name: 'Hero', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Columns', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Quote', exact: true }).click()
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })
  await page.getByLabel('Text', { exact: true }).fill('Left column words')
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })

  await page.getByRole('button', { name: 'Outline', exact: true }).click()
  await page.getByTestId('column-add-2').click()
  await page.getByRole('button', { name: 'Text', exact: true }).click()
  const inspector = page.getByTestId('section-inspector')
  await expect(inspector.getByRole('toolbar', { name: 'Formatting' })).toBeVisible({ timeout: 20_000 })
  await inspector.getByRole('textbox', { name: 'Text', exact: true }).fill('Right column words')
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })

  await page.getByRole('button', { name: 'Outline', exact: true }).click()
  await page.getByRole('button', { name: /Columns/ }).first().click()
  const columns = page.getByTestId('columns-inspector')
  await expect(columns.getByRole('radio', { name: '1:1' })).toBeChecked()
  await columns.getByRole('radio', { name: '2:1' }).click()
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })
  const order = columns.getByTestId('reading-order')
  await expect(order).toContainText('Keyboard and screen readers follow this order on every screen size.')
  await order.getByRole('listitem').nth(1).getByRole('button', { name: 'Up' }).click()
  await expect(saved).toHaveText('Saved', { timeout: 20_000 })

  async function boxes() {
    const frame = await previewFrame(page)
    expect(frame, 'columns preview').toBeTruthy()
    const left = await frame!.locator('.sk-col[data-col="1"]').boundingBox()
    const right = await frame!.locator('.sk-col[data-col="2"]').boundingBox()
    const text = await frame!.locator('body').innerText()
    return { left, right, text }
  }

  await page.getByRole('button', { name: 'Mobile', exact: true }).click()
  await expect.poll(async () => {
    const view = await boxes()
    return view.text.includes('Right column words') && view.text.includes('Left column words')
  }).toBe(true)
  const phone = await boxes()
  expect(phone.text.indexOf('Right column words')).toBeLessThan(phone.text.indexOf('Left column words'))
  expect(phone.right!.y).toBeLessThan(phone.left!.y)

  await page.getByRole('button', { name: 'Desktop', exact: true }).click()
  await expect.poll(async () => {
    const frame = await previewFrame(page)
    if (!frame) return 'missing'
    return frame.locator('.sk-columns').evaluate((el) => {
      const box = (col: string) => {
        const node = el.querySelector(`:scope > .sk-col[data-col="${col}"]`)
        if (!node) return null
        const rect = node.getBoundingClientRect()
        return { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
      }
      const left = box('1')
      const right = box('2')
      if (!left || !right) return 'missing-col'
      const overlap = Math.min(left.y + left.h, right.y + right.h) - Math.max(left.y, right.y)
      const sideBySide = el.clientWidth >= 1000 && left.w > right.w && right.x - left.x > 80 && overlap > 40
      return sideBySide ? 'side-by-side' : `wide ${el.clientWidth} left ${Math.round(left.x)}x${Math.round(left.w)} right ${Math.round(right.x)} overlap ${Math.round(overlap)}`
    })
  }, { timeout: 15_000 }).toBe('side-by-side')
})
