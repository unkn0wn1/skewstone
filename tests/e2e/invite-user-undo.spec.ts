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

async function apiJson(page: Page, method: string, path: string, body?: unknown) {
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

test('undoing an invite deactivates the unaccepted account', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)

  const stamp = Date.now()
  const invited = await apiJson(page, 'POST', '/api/v1/users', {
    email: `undo-invite-${stamp}@example.org`,
    name: 'Undo Invite E2E',
    role: 'editor',
  })
  const userId = (invited.user as { id: string; status: string }).id
  expect(userId).toBeTruthy()
  expect((invited.user as { status: string }).status).toBe('invited')

  const changes = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (changes.changes as { id: string; title: string }[]).find((c) => c.title === 'invite_user')
  expect(change, JSON.stringify(changes)).toBeTruthy()

  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, {
    reason: 'E2E undoing the invite.',
  })

  const after = await apiJson(page, 'GET', '/api/v1/users')
  expect((after.items as { id: string; status: string }[]).find((u) => u.id === userId)?.status).toBe('deactivated')

  const undone = await apiJson(page, 'GET', `/api/v1/agent/changes/${change!.id}/preview`)
  expect(undone.change.status).toBe('undone')
})
