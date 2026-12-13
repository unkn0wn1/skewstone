import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from 'playwright/test'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
const SITE_CSS = 'a { text-underline-offset: 0.15em; }'

function brandOpsSaved(page: Page, fragment: string) {
  return page.waitForResponse((res) => {
    if (!res.ok() || res.request().method() !== 'POST') return false
    if (!new URL(res.url()).pathname.endsWith('/api/v1/brand/ops')) return false
    return (res.request().postData() ?? '').includes(fragment)
  })
}

async function docsShot(page: Page, name: string, fullPage = true) {
  if (process.env.SB_SCREENSHOTS !== '1') return
  mkdirSync('docs/screenshots', { recursive: true })
  await page.screenshot({ path: `docs/screenshots/${name}`, fullPage })
}

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

async function expectSaved(page: Page) {
  await expect(page.getByTestId('save-status')).toHaveText('Saved', { timeout: 15_000 })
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

function publishedHomeHtml(): string | null {
  const roots = [process.env.SITEBUILDER_SITE_ROOT, join(process.cwd(), '.data', 'site')].filter((p): p is string => !!p)
  for (const root of roots) {
    const current = join(root, 'current')
    const home = join(current, 'index.html')
    if (existsSync(home)) return readFileSync(home, 'utf8')
    // Seeded pages may live in a subfolder.
    if (existsSync(current)) {
      for (const name of readdirSync(current, { withFileTypes: true })) {
        if (!name.isDirectory()) continue
        const nested = join(current, name.name, 'index.html')
        if (existsSync(nested) && readFileSync(nested, 'utf8').includes('site-header')) {
          return readFileSync(nested, 'utf8')
        }
      }
    }
  }
  return null
}

async function publishAPage(page: Page) {
  const list = await apiJson(page, 'GET', '/api/v1/pages?search=Winter%20appeal&page=1&pageSize=10')
  const item = (list.items as { id: string; title: string; state: string; hasUnpublishedChanges: boolean }[])
    .find((p) => p.title === 'Winter appeal') ?? list.items[0]
  expect(item, 'seed should include a page to publish').toBeTruthy()
  if (item.state === 'published' && !item.hasUnpublishedChanges) {
    if (publishedHomeHtml()) return
  }
  // No approvers: whoever may edit a page publishes it.
  await apiJson(page, 'POST', `/api/v1/pages/${item.id}/publish`, {
    overrideReason: 'Needed so the brand look can render on a live page.',
  })
  await expect.poll(() => (publishedHomeHtml() ? 'ready' : 'missing'), { timeout: 60_000 }).toBe('ready')
}

test('a brand change still publishes after leaving the page for the publish history', async ({ page }) => {
  test.setTimeout(180_000)
  await signIn(page)

  await publishAPage(page)

  await page.goto('/brand')
  await expect(page.getByRole('heading', { name: 'Brand and Design' })).toBeVisible({ timeout: 20_000 })
  await expectSaved(page)
  const cssCard = page.getByTestId('custom-css')
  await expect(cssCard.getByRole('heading', { name: 'Custom CSS (advanced)' })).toBeVisible()
  const cssSaved = brandOpsSaved(page, 'text-underline-offset')
  await cssCard.getByRole('textbox', { name: 'CSS' }).fill(SITE_CSS)
  await expect(page.getByTestId('save-status')).toHaveText('Saving…', { timeout: 15_000 })
  await cssSaved
  await expectSaved(page)
  await docsShot(page, 'custom-css-brand.png')
  // A status that was already Saved is not proof. The rule has to survive a reload.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Brand and Design' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('custom-css').getByRole('textbox', { name: 'CSS' })).toHaveValue(SITE_CSS, { timeout: 15_000 })
  // The menu look now lives on the Header; the body font is a brand change that reaches every page.
  // The short rule above is part of this same brand draft. There is no second publish.
  const fontSaved = brandOpsSaved(page, 'Georgia, serif')
  await page.getByLabel('Body font').fill('Georgia, serif')
  await fontSaved
  await expectSaved(page)

  await page.getByRole('button', { name: 'Publish' }).click()
  await page.getByRole('button', { name: 'Publish', exact: true }).last().click()
  await expect(page.getByTestId('brand-status')).toHaveText(/Publishing|Live/, { timeout: 15_000 })

  await expect.poll(() => {
    const html = publishedHomeHtml()
    if (!html) return 'missing'
    const georgia = html.includes('Georgia, serif')
    const underline = html.includes('text-underline-offset')
    if (georgia && underline) return 'ready'
    if (!georgia && !underline) return 'other'
    return georgia ? 'no-css' : 'no-font'
  }, { timeout: 60_000 }).toBe('ready')
})

test('undoing a published brand change restores the prior live look', async ({ page }) => {
  test.setTimeout(180_000)
  await signIn(page)
  await publishAPage(page)

  const baseCss = 'a.undo-brand-e2e-base { color: #111; }'
  const nextCss = 'a.undo-brand-e2e-next { color: #c00; }'

  async function publishCss(css: string) {
    const brand = await apiJson(page, 'GET', '/api/v1/brand')
    await apiJson(page, 'POST', '/api/v1/brand/ops', {
      baseRevision: brand.revision,
      ops: [{ op: 'replace', doc: { ...brand.doc, customCss: css } }],
    })
    await apiJson(page, 'POST', '/api/v1/brand/publish', {})
  }

  await publishCss(baseCss)
  await expect.poll(() => {
    const html = publishedHomeHtml()
    if (!html) return 'missing'
    return html.includes('undo-brand-e2e-base') ? 'ready' : 'waiting'
  }, { timeout: 60_000 }).toBe('ready')

  await publishCss(nextCss)
  await expect.poll(() => {
    const html = publishedHomeHtml()
    if (!html) return 'missing'
    if (html.includes('undo-brand-e2e-next')) return 'ready'
    return html.includes('undo-brand-e2e-base') ? 'still-base' : 'other'
  }, { timeout: 60_000 }).toBe('ready')

  const listed = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (listed.changes as { id: string; title: string; status: string }[]).find((c) => c.title === 'publish_brand')
  expect(change, JSON.stringify(listed)).toBeTruthy()

  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, {
    reason: 'E2E undoing the brand publish.',
  })

  await expect.poll(() => {
    const html = publishedHomeHtml()
    if (!html) return 'missing'
    const base = html.includes('undo-brand-e2e-base')
    const next = html.includes('undo-brand-e2e-next')
    if (base && !next) return 'ready'
    if (next) return 'still-next'
    return 'no-base'
  }, { timeout: 60_000 }).toBe('ready')
})

test('publishing a corner choice updates the live CSS, and undo puts the previous radii back', async ({ page }) => {
  test.setTimeout(180_000)
  await signIn(page)
  await publishAPage(page)

  await page.goto('/brand')
  await expect(page.getByRole('heading', { name: 'Brand and Design' })).toBeVisible({ timeout: 20_000 })
  await expectSaved(page)
  const saved = brandOpsSaved(page, '"corners":"round"')
  await page.getByTestId('brand-shape').getByLabel('Corners').selectOption('round')
  await saved
  await expectSaved(page)
  await page.reload()
  await expect(page.getByTestId('brand-shape').getByLabel('Corners')).toHaveValue('round', { timeout: 15_000 })

  await apiJson(page, 'POST', '/api/v1/brand/publish', {})
  await expect.poll(() => {
    const html = publishedHomeHtml()
    if (!html) return 'missing'
    return html.includes('--radius-card: 28px') ? 'ready' : 'waiting'
  }, { timeout: 60_000 }).toBe('ready')

  const listed = await apiJson(page, 'GET', '/api/v1/agent/changes?status=published&limit=50')
  const change = (listed.changes as { id: string; title: string }[]).find((c) => c.title === 'publish_brand')
  expect(change, JSON.stringify(listed)).toBeTruthy()
  await apiJson(page, 'POST', `/api/v1/agent/changes/${change!.id}/undo`, {
    reason: 'E2E undoing the shape publish.',
  })

  await expect.poll(() => {
    const html = publishedHomeHtml()
    if (!html) return 'missing'
    if (html.includes('--radius-card: 28px')) return 'still-round'
    return html.includes('--radius-card: 20px') ? 'ready' : 'other'
  }, { timeout: 60_000 }).toBe('ready')
})
