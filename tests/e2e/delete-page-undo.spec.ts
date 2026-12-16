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

test('undoing a live page delete puts that version live again', async ({ page }) => {
  test.setTimeout(120_000)
  await signIn(page)

  const created = await apiJson(page, 'POST', '/api/v1/pages', {
    title: `Delete undo ${Date.now()}`,
    template: 'standard',
  })
  const pageId = (created.page as { id: string }).id
  await apiJson(page, 'POST', '/api/v1/gui/pages/ops', { page_id: pageId,
    base_revision: 0, reason: 'Autosaved in the page editor',
    ops: [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Live then deleted then live.' } } }],
  })
  const published = await apiJson(page, 'POST', `/api/v1/pages/${pageId}/publish`, {})
  for (let i = 0; i < 30; i++) {
    const job = await apiJson(page, 'GET', `/api/v1/jobs/${(published as { jobId: string }).jobId}`)
    if ((job as { state?: string }).state === 'done') break
    await page.waitForTimeout(500)
  }
  const liveId = ((await apiJson(page, 'GET', `/api/v1/pages/${pageId}`)).page as { publishedVersionId: string }).publishedVersionId
  expect(liveId).toBeTruthy()

  await apiJson(page, 'DELETE', `/api/v1/pages/${pageId}`)
  expect((await apiJson(page, 'GET', '/api/v1/pages/bin')).items.some((p: { id: string }) => p.id === pageId)).toBe(true)

  const changes = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (changes.changes as { id: string; title: string }[]).find((c) => c.title === 'delete_page')
  expect(change, JSON.stringify(changes)).toBeTruthy()

  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, {
    reason: 'E2E undoing the delete.',
  })

  for (let i = 0; i < 30; i++) {
    const got = await apiJson(page, 'GET', `/api/v1/pages/${pageId}`)
    if ((got.page as { workflowState?: string; publishedVersionId?: string | null }).publishedVersionId === liveId) break
    await page.waitForTimeout(500)
  }
  const after = (await apiJson(page, 'GET', `/api/v1/pages/${pageId}`)).page as {
    deletedAt?: string | null
    publishedVersionId?: string | null
    workflowState?: string
  }
  expect(after.deletedAt ?? null).toBeNull()
  expect(after.publishedVersionId).toBe(liveId)
  expect(after.workflowState).toBe('published')
})
