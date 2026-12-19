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
  await page.getByRole('link', { name, exact: true }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible({ timeout: 20_000 })

  const listed = (await apiJson(page, 'GET', '/api/v1/install/people')) as { people: { id: string; name: string }[]; sites: { name: string }[] }
  const person = listed.people.find((item) => item.name === name)
  expect(person).toBeTruthy()
  const got = (await apiJson(page, 'GET', `/api/v1/install/people/${person!.id}`)) as { person: { memberships: { name: string }[] } }
  for (const row of got.person.memberships) {
    await expect(page.getByRole('combobox', { name: `Role on ${row.name}`, exact: true })).toBeVisible()
  }
  await expect(page.getByRole('combobox', { name: `Role on ${got.person.memberships[0]!.name}`, exact: true })).toHaveValue('publisher')
  await expect(page.getByTestId('membership-status').first()).toHaveText('Active')
})
