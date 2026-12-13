// Settings › Tracking: one preset through the form, then the live release.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from 'playwright/test'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
const FATHOM = 'https://cdn.usefathom.com'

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

function publishedFiles(): { html: string; analytics: string } | null {
  const roots = [process.env.SITEBUILDER_SITE_ROOT, join(process.cwd(), '.data', 'e2e', 'site'), join(process.cwd(), '.data', 'site')].filter((p): p is string => !!p)
  for (const root of roots) {
    const current = join(root, 'current')
    if (!existsSync(current)) continue
    const analyticsPath = join(current, 'analytics.js')
    const analytics = existsSync(analyticsPath) ? readFileSync(analyticsPath, 'utf8') : ''
    const home = join(current, 'index.html')
    if (existsSync(home)) return { html: readFileSync(home, 'utf8'), analytics }
    for (const name of readdirSync(current, { withFileTypes: true })) {
      if (!name.isDirectory()) continue
      const nested = join(current, name.name, 'index.html')
      if (!existsSync(nested)) continue
      const html = readFileSync(nested, 'utf8')
      if (html.includes('http-equiv="Content-Security-Policy"')) return { html, analytics }
    }
  }
  return null
}

function cspDirectives(html: string): Record<string, string> {
  const raw = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] ?? ''
  const decoded = raw.replace(/&#39;|&apos;/g, "'")
  const out: Record<string, string> = {}
  for (const part of decoded.split(';')) {
    const bits = part.trim().split(/\s+/)
    const name = bits.shift()
    if (name) out[name] = bits.join(' ')
  }
  return out
}

async function publishAPage(page: Page) {
  const list = await apiJson(page, 'GET', '/api/v1/pages?search=Winter%20appeal&page=1&pageSize=10')
  const item = (list.items as { id: string; title: string; state: string; hasUnpublishedChanges: boolean }[])
    .find((p) => p.title === 'Winter appeal') ?? list.items[0]
  expect(item, 'seed should include a page to publish').toBeTruthy()
  if (item.state === 'published' && !item.hasUnpublishedChanges && publishedFiles()) return
  await apiJson(page, 'POST', `/api/v1/pages/${item.id}/publish`, {
    overrideReason: 'Needed so a tracking save rebuilds a live page.',
  })
  await expect.poll(() => (publishedFiles() ? 'ready' : 'missing'), { timeout: 60_000 }).toBe('ready')
}

test('a Fathom site id saved on Settings › Tracking reaches the live page', async ({ page }) => {
  test.setTimeout(180_000)
  const siteId = `E2E${Date.now().toString(36).slice(-6).toUpperCase()}`
  await signIn(page)
  // A live release is what makes the form queue a rebuild of analytics.js and the page CSP.
  await publishAPage(page)

  await page.goto('/settings/tracking')
  await expect(page.getByRole('heading', { name: 'Tracking' })).toBeVisible({ timeout: 20_000 })
  const field = page.getByLabel('Fathom site id')
  await expect(field).toBeVisible()
  await field.fill(siteId)

  const pending = page.waitForResponse((res) => {
    if (!res.ok() || res.request().method() !== 'PATCH') return false
    return new URL(res.url()).pathname.endsWith('/settings')
  })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const saved = await pending
  const body = await saved.json()
  expect(body.settings.tracking.scripts).toEqual([{ preset: 'fathom', siteId }])
  expect(body.rebuilding).toBe(true)
  await expect(page.getByText('Saved. Updating the live site now.')).toBeVisible()

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Tracking' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByLabel('Fathom site id')).toHaveValue(siteId)

  await expect.poll(() => {
    const files = publishedFiles()
    if (!files) return 'missing'
    if (!files.analytics.includes(`"data-site","${siteId}"`)) return 'no-snippet'
    if (!files.analytics.includes(`${FATHOM}/script.js`)) return 'no-script'
    const csp = cspDirectives(files.html)
    if (!csp['script-src']?.includes(FATHOM) || !csp['img-src']?.includes(FATHOM) || !csp['connect-src']?.includes(FATHOM)) return 'no-csp'
    if (!files.html.includes('src="/analytics.js"')) return 'no-tag'
    return 'ready'
  }, { timeout: 60_000 }).toBe('ready')

  const files = publishedFiles()
  expect(files).toBeTruthy()
  expect(files!.analytics).toContain(`f.setAttribute("data-site","${siteId}")`)
  expect(files!.analytics).toContain(`${FATHOM}/script.js`)
  expect(files!.html).toContain('src="/analytics.js"')
  expect(files!.html).not.toContain(`data-site","${siteId}"`)
  const csp = cspDirectives(files!.html)
  expect(csp['script-src']).toContain(FATHOM)
  expect(csp['img-src']).toContain(FATHOM)
  expect(csp['connect-src']).toContain(FATHOM)
  expect(csp['style-src'] ?? '').not.toContain(FATHOM)
  expect(csp['frame-src'] ?? '').not.toContain(FATHOM)

  // The suite shares one live site. Clear the preset through the same form so later pages do not keep this host.
  await page.getByLabel('Fathom site id').fill('')
  const cleared = page.waitForResponse((res) => {
    if (!res.ok() || res.request().method() !== 'PATCH') return false
    return new URL(res.url()).pathname.endsWith('/settings')
  })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const clearedBody = await (await cleared).json()
  expect(clearedBody.settings.tracking.scripts ?? []).toEqual([])
  expect(clearedBody.rebuilding).toBe(true)
  await expect.poll(() => {
    const next = publishedFiles()
    if (!next) return 'missing'
    if (next.analytics.includes(siteId) || next.html.includes(FATHOM)) return 'still-there'
    return 'cleared'
  }, { timeout: 60_000 }).toBe('cleared')
})
