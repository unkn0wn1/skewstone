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

test('undoing a created preview link revokes it', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)

  const status = await apiJson(page, 'GET', '/api/v1/preview-links/status')
  expect(status.configured, JSON.stringify(status)).toBe(true)
  await apiJson(page, 'PATCH', '/api/v1/settings', { previewLinks: { enabled: true } })

  const pages = await apiJson(page, 'GET', '/api/v1/pages?pageSize=5')
  const draft =
    (pages.items as { id: string; state?: string }[] | undefined)?.find((p) => p.state !== 'live') ??
    (pages.items as { id: string }[] | undefined)?.[0]
  expect(draft, JSON.stringify(pages)).toBeTruthy()

  const created = await apiJson(page, 'POST', '/api/v1/preview-links', {
    subject_type: 'page',
    subject_id: draft!.id,
    days: 7,
    label: 'E2E undo',
  })
  const linkId = (created.link as { id: string }).id

  const changes = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (changes.changes as { id: string; title: string }[]).find((c) => c.title === 'create_preview_link')
  expect(change, JSON.stringify(changes)).toBeTruthy()

  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, {
    reason: 'E2E undoing the preview link create.',
  })

  const listed = await apiJson(page, 'GET', `/api/v1/preview-links?subject_type=page&subject_id=${draft!.id}`)
  const link = (listed.links as { id: string; state: string }[]).find((l) => l.id === linkId)
  expect(link?.state).toBe('revoked')

  const undone = await apiJson(page, 'GET', `/api/v1/agent/changes/${change!.id}/preview`)
  expect(undone.change.status).toBe('undone')
})
