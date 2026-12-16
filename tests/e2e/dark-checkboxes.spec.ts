import { expect, test, type Locator, type Page } from 'playwright/test'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

async function style(box: Locator) {
  return box.evaluate((el) => {
    const s = getComputedStyle(el)
    return { bg: s.backgroundColor, border: s.borderTopColor, borderStyle: s.borderTopStyle, outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`, opacity: s.opacity }
  })
}

async function securityBoxes(page: Page) {
  await page.goto('/settings/security')
  const boxes = page.locator('input[type=checkbox]')
  await boxes.first().waitFor()
  const n = await boxes.count()
  let checked: Locator | undefined
  let unchecked: Locator | undefined
  for (let i = 0; i < n; i++) {
    if (await boxes.nth(i).isChecked()) checked ??= boxes.nth(i)
    else unchecked ??= boxes.nth(i)
  }
  if (!checked || !unchecked) throw new Error('The security page needs one checked and one unchecked checkbox.')
  return { checked, unchecked }
}

test('dark mode checkboxes show checked, unchecked, focus and disabled as distinct states', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await signIn(page)
  await expect(page.locator('html')).toHaveClass(/dark/)
  const { checked, unchecked } = await securityBoxes(page)

  const on = await style(checked)
  const off = await style(unchecked)
  expect(off.bg).toBe('rgb(17, 24, 39)')
  expect(off.border).toBe('rgb(156, 163, 175)')
  expect(on.bg).toBe('rgb(37, 99, 235)')
  expect(on.bg).not.toBe(off.bg)

  await unchecked.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(unchecked).toBeFocused()
  const focused = await style(unchecked)
  expect(focused.outline).toBe('solid 2px rgb(96, 165, 250)')

  await unchecked.evaluate((el: HTMLInputElement) => { el.disabled = true })
  const disabled = await style(unchecked)
  expect(Number(disabled.opacity)).toBeLessThan(0.6)
  expect(disabled.borderStyle).toBe('dashed')
})

test('light mode checkboxes keep their colours', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await signIn(page)
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  const { checked, unchecked } = await securityBoxes(page)
  expect(await style(unchecked)).toMatchObject({ bg: 'rgb(255, 255, 255)', borderStyle: 'solid', opacity: '1' })
  const on = await style(checked)
  expect(on.bg).toBe(await checked.evaluate((el) => getComputedStyle(el).color))
  await unchecked.evaluate((el: HTMLInputElement) => { el.disabled = true })
  expect((await style(unchecked)).borderStyle).toBe('solid')
})
