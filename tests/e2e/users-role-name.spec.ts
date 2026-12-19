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

async function apiJson(page: Page, method: string, path: string, body?: unknown): Promise<unknown> {
  const origin = new URL(page.url()).origin
  const res = await page.request.fetch(path, {
    method,
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    data: body,
  })
  const text = await res.text()
  expect(res.ok(), `${method} ${path} ${res.status()}: ${text}`).toBeTruthy()
  return text ? JSON.parse(text) : {}
}

test('each role select is named for its person', async ({ page }) => {
  await signIn(page)
  const stamp = `${Date.now().toString(36)}${test.info().parallelIndex}`
  const name = `Role Label ${stamp}`
  await apiJson(page, 'POST', '/api/v1/users', {
    email: `role-label-${stamp}@example.org`,
    name,
    role: 'publisher',
    active: true,
  })

  await page.goto('/global/people')
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible({ timeout: 20_000 })

  const listed = (await apiJson(page, 'GET', '/api/v1/install/people')) as { people: { name: string }[] }
  const counts = new Map<string, number>()
  for (const item of listed.people) {
    const label = `Role for ${item.name}`
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  expect(counts.get(`Role for ${name}`)).toBe(1)

  await expect(page.getByRole('combobox', { name: `Role for ${name}`, exact: true })).toBeVisible({ timeout: 20_000 })
  for (const [label, count] of counts) {
    await expect(page.getByRole('combobox', { name: label, exact: true })).toHaveCount(count)
  }
  await expect(page.getByRole('combobox', { name: 'Role', exact: true })).toHaveCount(1)
  await expect(page.getByRole('combobox')).toHaveCount(listed.people.length + 2)
})
