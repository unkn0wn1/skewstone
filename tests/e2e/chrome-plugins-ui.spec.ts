// Header and footer plugin picker. Screenshots are written only when CHROME_UI_SCREENSHOT_DIR is set,
// so a normal e2e run does not write outside the repo.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from 'playwright/test'
import { writeTarGz } from '../../shared/plugins/archive'
import { coreRangeFor } from '../../shared/plugins/semver'
import { ADMIN_EMAIL, PASSWORD, startServer, type TestServer } from '../api/server'

const shotDir = process.env.CHROME_UI_SCREENSHOT_DIR
const HEADER_MARK = 'Harbour header plugin'
const FOOTER_MARK = 'Harbour footer plugin'

function archive(slot: 'header' | 'footer') {
  const id = slot === 'header' ? 'harbour-header' : 'harbour-footer'
  const html = slot === 'header'
    ? `<header class="chrome-header"><p>${HEADER_MARK}</p><a href="/">Home</a></header>`
    : `<footer class="chrome-footer"><p>${FOOTER_MARK}</p></footer>`
  const manifest: Record<string, unknown> = {
    id,
    name: slot === 'header' ? 'Harbour header' : 'Harbour footer',
    version: '1.0.0',
    sitebuilder: coreRangeFor('0.4.0'),
    permissions: slot === 'header' ? ['chrome', 'settings'] : ['chrome'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    slot,
    chrome: slot === 'header' ? { template: 'header.html', overHero: true } : { template: 'footer.html' },
  }
  if (slot === 'header') {
    manifest.settings = { type: 'object', fields: { label: { type: 'string', max: 40, default: 'Harbour' } } }
  }
  return writeTarGz([
    { path: 'plugin.json', bytes: Buffer.from(JSON.stringify(manifest)) },
    { path: slot === 'header' ? 'header.html' : 'footer.html', bytes: Buffer.from(html) },
  ])
}

async function shot(page: Page, name: string, fullPage = false) {
  if (!shotDir) return
  mkdirSync(shotDir, { recursive: true })
  await page.screenshot({ path: join(shotDir, name), fullPage })
}

async function apiJson(page: Page, base: string, method: string, path: string, body?: unknown): Promise<Record<string, any>> {
  const end = Date.now() + 45_000
  let res
  let text = ''
  for (;;) {
    res = await page.request.fetch(`${base}/api/v1${path}`, {
      method,
      headers: { Origin: base, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      data: body,
    })
    text = await res.text()
    if (res.status() !== 409 || !text.includes('being published') || Date.now() > end) break
    await page.waitForTimeout(400)
  }
  expect(res!.ok(), `${method} ${path} ${res!.status()} ${text}`).toBeTruthy()
  return text ? (JSON.parse(text) as Record<string, any>) : {}
}

async function installPlugin(page: Page, base: string, slot: 'header' | 'footer') {
  const end = Date.now() + 60_000
  let res
  let text = ''
  for (;;) {
    res = await page.request.fetch(`${base}/api/v1/plugins`, {
      method: 'POST',
      headers: { Origin: base },
      multipart: {
        archive: { name: `${slot}.tar.gz`, mimeType: 'application/gzip', buffer: archive(slot) },
      },
    })
    text = await res.text()
    if (res.status() !== 409 || !text.includes('being published') || Date.now() > end) break
    await page.waitForTimeout(400)
  }
  expect(res!.ok(), `install ${slot} ${res!.status()} ${text}`).toBeTruthy()
  const body = JSON.parse(text) as { status?: string; pluginId?: string }
  expect(body.status).toBe('enabled')
  return body
}

async function waitJob(page: Page, base: string, id: string) {
  const end = Date.now() + 60_000
  for (;;) {
    const job = await apiJson(page, base, 'GET', `/jobs/${id}`)
    if (job.state === 'done') return
    if (job.state === 'failed') throw new Error(typeof job.lastError === 'string' ? job.lastError : 'publish failed')
    if (Date.now() > end) throw new Error(`job ${id} still ${String(job.state)}`)
    await page.waitForTimeout(200)
  }
}

async function signIn(page: Page, base: string) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(`${base}/login`)
  await page.getByLabel('Email').fill(ADMIN_EMAIL)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

async function partIds(page: Page, base: string) {
  const listed = await apiJson(page, base, 'GET', '/site-parts')
  const items = listed.items as { id: string; kind: string }[]
  const header = items.find((item) => item.kind === 'header')
  const footer = items.find((item) => item.kind === 'footer')
  if (!header || !footer) throw new Error('seed did not create a header and a footer')
  return { headerId: header.id, footerId: footer.id }
}

async function openPart(page: Page, base: string, id: string, heading: string) {
  await page.goto(`${base}/site-parts/${id}`)
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('save-status')).toHaveText('Saved', { timeout: 20_000 })
}

async function previewHtml(page: Page): Promise<string> {
  const frame = page.locator('iframe[title="Page preview"]')
  await frame.first().waitFor({ timeout: 20_000 })
  const inner = await frame.first().contentFrame()
  if (!inner) return ''
  return inner.locator('html').evaluate((el) => el.outerHTML).catch(() => '')
}

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

test.describe('chrome plugin selector', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 })
  let server: TestServer
  let headerId = ''
  let footerId = ''

  test.beforeAll(async () => {
    server = await startServer()
  })

  test.afterAll(async () => {
    await server?.stop()
  })

  test('hides the template choice when no chrome plugin is installed', async ({ page }) => {
    const base = server.baseUrl
    await signIn(page, base)
    const ids = await partIds(page, base)
    headerId = ids.headerId
    footerId = ids.footerId

    await openPart(page, base, headerId, 'Header and top strip')
    await expect(page.getByTestId('chrome-plugin-select')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Header template' })).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: 'Menu', exact: true })).toBeVisible()
    await shot(page, '01-header-editor-no-plugin.png')

    await openPart(page, base, footerId, 'Footer')
    await expect(page.getByTestId('chrome-plugin-select')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Footer template' })).toHaveCount(0)
    await expect(page.getByLabel('Email')).toBeVisible()
  })

  test('lets the editor pick a header plugin and a footer plugin', async ({ page }) => {
    const base = server.baseUrl
    await signIn(page, base)
    await installPlugin(page, base, 'header')
    await installPlugin(page, base, 'footer')

    await openPart(page, base, headerId, 'Header and top strip')
    const headerTemplate = page.getByTestId('chrome-plugin-select')
    await expect(headerTemplate.getByRole('heading', { name: 'Header template' })).toBeVisible()
    const headerSaved = page.waitForResponse((res) => res.url().includes(`/site-parts/${headerId}/ops`) && res.request().method() === 'POST' && res.ok())
    await headerTemplate.getByRole('combobox', { name: 'Template' }).selectOption('harbour-header')
    await headerSaved
    await expect(page.getByTestId('save-status')).toHaveText('Saved', { timeout: 20_000 })
    await expect(page.getByText('Your menus, links, and brand settings are passed to this template.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Plugin settings' })).toHaveAttribute('href', /\/settings\/plugins#plugin-harbour-header$/)
    await expect.poll(() => previewHtml(page), { timeout: 20_000 }).toContain(HEADER_MARK)
    await headerTemplate.scrollIntoViewIfNeeded()
    await shot(page, '02-header-editor-with-plugin.png')

    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(page.locator('html')).toHaveClass(/dark/, { timeout: 10_000 })
    await page.waitForTimeout(300)
    await headerTemplate.scrollIntoViewIfNeeded()
    await shot(page, '03-header-editor-with-plugin-dark.png')
    await page.emulateMedia({ colorScheme: 'light' })
    await expect(page.locator('html')).not.toHaveClass(/dark/, { timeout: 10_000 })

    await openPart(page, base, footerId, 'Footer')
    const footerTemplate = page.getByTestId('chrome-plugin-select')
    await expect(footerTemplate.getByRole('heading', { name: 'Footer template' })).toBeVisible()
    const footerSaved = page.waitForResponse((res) => res.url().includes(`/site-parts/${footerId}/ops`) && res.request().method() === 'POST' && res.ok())
    await footerTemplate.getByRole('combobox', { name: 'Template' }).selectOption('harbour-footer')
    await footerSaved
    await expect(page.getByTestId('save-status')).toHaveText('Saved', { timeout: 20_000 })
    await expect.poll(() => previewHtml(page), { timeout: 20_000 }).toContain(FOOTER_MARK)
    await footerTemplate.scrollIntoViewIfNeeded()
    await shot(page, '04-footer-editor-with-plugin.png')
  })

  test('publishes both chrome plugins onto one rendered page', async ({ page }) => {
    const base = server.baseUrl
    await signIn(page, base)
    const headerPublish = await apiJson(page, base, 'POST', `/site-parts/${headerId}/publish`, {})
    const footerPublish = await apiJson(page, base, 'POST', `/site-parts/${footerId}/publish`, {})
    if (headerPublish.jobId) await waitJob(page, base, String(headerPublish.jobId))
    if (footerPublish.jobId) await waitJob(page, base, String(footerPublish.jobId))

    const header = await apiJson(page, base, 'GET', `/site-parts/${headerId}`)
    const footer = await apiJson(page, base, 'GET', `/site-parts/${footerId}`)
    expect(header.doc.pluginId).toBe('harbour-header')
    expect(footer.doc.pluginId).toBe('harbour-footer')
    const preview = await apiJson(page, base, 'POST', '/preview/site-part', {
      parts: [
        { partId: headerId, doc: header.doc },
        { partId: footerId, doc: footer.doc },
      ],
    })
    await page.setContent(browserHtml(String(preview.html)), { waitUntil: 'load' })
    await expect(page.getByText(HEADER_MARK)).toBeVisible()
    await expect(page.getByText(FOOTER_MARK)).toBeVisible()
    await shot(page, '06-rendered-chrome-preview.png', true)
  })

  test('warns when the header plugin is turned off and can return to the built-in header', async ({ page }) => {
    const base = server.baseUrl
    await signIn(page, base)
    await apiJson(page, base, 'POST', '/plugins/harbour-header/disable', {})
    await openPart(page, base, headerId, 'Header and top strip')

    await expect(page.getByTestId('chrome-plugin-warning')).toBeVisible()
    await expect(page.getByText('This header plugin is turned off or uninstalled. The site is using the built-in header.')).toBeVisible()
    await expect(page.getByText('Header plugin "harbour-header" is turned off. The built-in header will be used instead.')).toBeVisible()
    await expect.poll(() => previewHtml(page), { timeout: 20_000 }).not.toContain(HEADER_MARK)
    await expect.poll(() => previewHtml(page), { timeout: 20_000 }).toContain('class="site-header')
    await page.getByTestId('chrome-plugin-warning').scrollIntoViewIfNeeded()
    await shot(page, '05-header-editor-missing-plugin-warning.png')

    const cleared = page.waitForResponse((res) => res.url().includes(`/site-parts/${headerId}/ops`) && res.request().method() === 'POST' && res.ok())
    await page.getByRole('button', { name: 'Use built-in default' }).click()
    await cleared
    await expect(page.getByTestId('save-status')).toHaveText('Saved', { timeout: 20_000 })
    await expect(page.getByTestId('chrome-plugin-warning')).toHaveCount(0)
    await expect(page.getByText('Header plugin "harbour-header" is turned off. The built-in header will be used instead.')).toHaveCount(0)
    const doc = await apiJson(page, base, 'GET', `/site-parts/${headerId}`)
    expect(doc.doc.pluginId ?? null).toBeNull()
  })
})
