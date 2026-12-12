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

test('undoing a token pause restores active status', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)

  const minted = await apiJson(page, 'POST', '/api/v1/agent/tokens', {
    name: `Undo token ${Date.now()}`,
    access: 'draft',
    rules: [],
  })
  const tokenId = (minted.token as { id: string; status: string }).id
  expect(tokenId).toBeTruthy()
  expect((minted.token as { status: string }).status).toBe('active')

  await apiJson(page, 'PATCH', `/api/v1/agent/tokens/${tokenId}`, { status: 'paused' })
  const mid = await apiJson(page, 'GET', '/api/v1/agent/tokens')
  expect((mid.tokens as { id: string; status: string }[]).find((t) => t.id === tokenId)?.status).toBe('paused')

  const changes = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (changes.changes as { id: string; title: string }[]).find((c) => c.title === 'update_token')
  expect(change, JSON.stringify(changes)).toBeTruthy()

  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, {
    reason: 'E2E undoing the token pause.',
  })

  const after = await apiJson(page, 'GET', '/api/v1/agent/tokens')
  expect((after.tokens as { id: string; status: string }[]).find((t) => t.id === tokenId)?.status).toBe('active')

  const undone = await apiJson(page, 'GET', `/api/v1/agent/changes/${change!.id}/preview`)
  expect(undone.change.status).toBe('undone')
})
