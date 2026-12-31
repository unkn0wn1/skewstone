// E2E coverage for the redesigned Settings -> Plugins List/Detail views,
// Builder plugin contracts inspector (Page Editor + Site Parts), and Google Gemini AI settings.
import { expect, test, type Page } from 'playwright/test'
import { newId } from '../../shared/ids'
import { writeTarGz } from '../../shared/plugins/archive'
import { coreRangeFor } from '../../shared/plugins/semver'
import { ADMIN_EMAIL, PASSWORD, startServer, type TestServer } from '../api/server'

function makeHeaderArchive() {
  return writeTarGz([
    {
      path: 'plugin.json',
      bytes: Buffer.from(JSON.stringify({
        id: 'two-tier-header',
        name: 'Two-tier Header',
        description: 'Two-row navigation header with utility links.',
        version: '0.1.9',
        sitebuilder: coreRangeFor('0.4.0'),
        permissions: ['chrome', 'settings'],
        csp: { img: [], frame: [], script: [], connect: [], font: [] },
        slot: 'header',
        settings: {
          type: 'object',
          fields: {
            showUtilityTab: { type: 'boolean', default: true },
            ctaLabel: { type: 'string', max: 30, default: 'Donate' },
          },
        },
        chrome: { template: 'header.html', css: 'header.css' },
      })),
    },
    { path: 'header.html', bytes: Buffer.from('<header class="two-tier"><a href="/donate">{{settings.ctaLabel}}</a></header>') },
    { path: 'header.css', bytes: Buffer.from('.two-tier { display: flex; }') },
  ])
}

function makeCatalogueArchive() {
  return writeTarGz([
    {
      path: 'plugin.json',
      bytes: Buffer.from(JSON.stringify({
        id: 'aau-sponsor-catalogue',
        name: 'AAU Sponsor Catalogue',
        version: '0.1.0',
        sitebuilder: coreRangeFor('0.4.0'),
        permissions: ['blocks', 'settings'],
        csp: { img: ['https://www.animalaidunlimited.org'], frame: [], script: [], connect: [], font: [] },
        scripts: ['catalogue.js'],
        settings: {
          type: 'object',
          fields: {
            sponsorsEndpoint: { type: 'endpoint', endpoint: 'sponsors' },
          },
        },
        endpoints: [
          {
            name: 'sponsors',
            method: 'GET',
            params: [{ name: 'species', in: 'query', type: 'string', required: false }],
            response: { type: 'object', fields: { total: { type: 'number', required: true } } },
            example: { total: 24 },
          },
        ],
        blocks: [
          {
            type: 'Catalogue',
            v: 1,
            label: 'Sponsor catalogue',
            category: 'Lists',
            props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } },
            template: 'catalogue.html',
            css: 'catalogue.css',
            example: { heading: 'Sponsor an animal' },
            agent: { writable: true, describe: 'Live sponsor catalogue.' },
            money: false,
          },
        ],
        head: [],
      })),
    },
    { path: 'catalogue.html', bytes: Buffer.from('<section class="aau-cat"><h2>{{heading}}</h2></section>') },
    { path: 'catalogue.css', bytes: Buffer.from('.aau-cat { padding: 1rem; }') },
    { path: 'catalogue.js', bytes: Buffer.from('console.log("catalogue");') },
  ])
}

async function signIn(page: Page, base: string) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${base}/login`)
  await page.getByLabel('Email').fill(ADMIN_EMAIL)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

async function apiJson(page: Page, base: string, method: string, path: string, body?: unknown): Promise<Record<string, any>> {
  const end = Date.now() + 30_000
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
    await page.waitForTimeout(300)
  }
  expect(res!.ok(), `${method} ${path} ${res!.status()} ${text}`).toBeTruthy()
  return text ? (JSON.parse(text) as Record<string, any>) : {}
}

test.describe('plugins redesign, builder contracts and gemini AI settings', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 })
  let server: TestServer

  test.beforeAll(async () => {
    server = await startServer()
  })

  test.afterAll(async () => {
    await server?.stop()
  })

  test('renders plugins list and detail views, chrome CSS, and builder contracts', async ({ page }) => {
    const base = server.baseUrl
    await signIn(page, base)

    for (const [name, buf] of [['header.tar.gz', makeHeaderArchive()], ['cat.tar.gz', makeCatalogueArchive()]] as const) {
      const res = await page.request.fetch(`${base}/api/v1/plugins`, {
        method: 'POST',
        headers: { Origin: base },
        multipart: {
          archive: { name, mimeType: 'application/gzip', buffer: buf },
          trustScripts: 'true',
          confirmOrigins: 'true',
        },
      })
      expect(res.ok(), await res.text()).toBeTruthy()
    }

    await apiJson(page, base, 'PUT', '/plugins/aau-sponsor-catalogue/settings', {
      settings: { sponsorsEndpoint: '/api/sponsors' },
    })

    // Wire header plugin to site header
    const parts = (await apiJson(page, base, 'GET', '/site-parts')).items as { id: string; kind: string }[]
    const headerPart = parts.find((p) => p.kind === 'header')!
    const headerDoc = await apiJson(page, base, 'GET', `/site-parts/${headerPart.id}`)
    await apiJson(page, base, 'POST', `/site-parts/${headerPart.id}/ops`, {
      base_revision: headerDoc.revision,
      ops: [{ op: 'replace', doc: { ...headerDoc.doc, pluginId: 'two-tier-header' } }],
      reason: 'Use two-tier header plugin',
    })

    // Place aau-sponsor-catalogue/Catalogue on a page (retry briefly while plugin install publish finishes)
    const created = await apiJson(page, base, 'POST', '/pages', { title: 'Sponsor an animal', template: 'standard', slug: 'sponsor-animals' })
    const pageId = String(created.page.id)
    await expect.poll(async () => {
      const pageDoc = await apiJson(page, base, 'GET', `/pages/${pageId}`)
      const res = await page.request.fetch(`${base}/api/v1/gui/pages/ops`, {
        method: 'POST',
        headers: { Origin: base, 'Content-Type': 'application/json' },
        data: {
          page_id: pageId,
          base_revision: pageDoc.revision,
          ops: [{ op: 'add_block', block: { id: newId('block'), type: 'aau-sponsor-catalogue/Catalogue', props: { heading: 'Sponsor an animal' } } }],
          reason: 'Add sponsor catalogue section',
        },
      })
      return res.ok()
    }, { timeout: 20_000 }).toBe(true)

    // List view
    await page.goto(`${base}/settings/plugins`)
    await expect(page.getByRole('heading', { name: 'Plugins', level: 1 })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('plugin-row-two-tier-header')).toContainText('Site header')
    await expect(page.getByTestId('plugin-row-aau-sponsor-catalogue')).toContainText('1 page')
    await expect(page.getByTestId('plugin-row-aau-sponsor-catalogue')).toContainText('Runs JS')

    // Click into Two-tier Header detail view
    await page.getByTestId('plugin-row-two-tier-header').getByRole('link', { name: 'Two-tier Header' }).click()
    await expect(page.getByTestId('plugin-detail-two-tier-header')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('Show utility tab')).toBeVisible()
    await expect(page.getByText('CTA label')).toBeVisible()
    // Custom CSS is present on header chrome plugins
    await page.getByTestId('plugin-css-section').locator('summary').click()
    await expect(page.getByTestId('plugin-css')).toBeVisible()

    // Check AAU Sponsor Catalogue detail view
    await page.goto(`${base}/settings/plugins/aau-sponsor-catalogue`)
    await expect(page.getByTestId('plugin-detail-aau-sponsor-catalogue')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('plugin-usage-section')).toContainText('Sponsor an animal')
    await expect(page.getByTestId('plugin-origins-section')).toContainText('https://www.animalaidunlimited.org')
    await expect(page.getByTestId('plugin-code-section')).toContainText('/plugins/aau-sponsor-catalogue/catalogue.js')
    await expect(page.getByTestId('plugin-code-section')).toContainText('/api/sponsors')

    // Hash redirect compatibility
    await page.goto(`${base}/settings/plugins#plugin-two-tier-header`)
    await expect(page).toHaveURL(/\/settings\/plugins\/two-tier-header$/, { timeout: 20_000 })

    // Builder Page Editor inspector shows plugin contracts when a plugin block is selected
    await page.goto(`${base}/pages/${pageId}`)
    await expect(page.getByRole('heading', { name: 'Sponsor an animal' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: /Sponsor catalogue/i }).first().click()
    const summary = page.getByTestId('plugin-contract-summary')
    await expect(summary).toBeVisible({ timeout: 20_000 })
    await expect(summary).toContainText('sponsors')
    await expect(summary).toContainText('/api/sponsors')
    await expect(summary).toContainText('/plugins/aau-sponsor-catalogue/catalogue.js')
    await expect(summary).toContainText('https://www.animalaidunlimited.org')

    // Nonexistent plugin detail URL shows a clean empty state with back link
    await page.goto(`${base}/settings/plugins/does-not-exist`)
    await expect(page.getByText('Plugin not found')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('plugins-back-link')).toBeVisible()

    // Site Parts inspector shows plugin contracts for active header plugin
    await page.goto(`${base}/site-parts/${headerPart.id}`)
    await expect(page.getByTestId('chrome-plugin-select').getByTestId('plugin-contract-summary')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('chrome-plugin-select').getByTestId('plugin-contract-summary')).toContainText('No declared API contracts.')
  })

  test('lets admins choose Google Gemini in Settings -> AI with recommended and custom models', async ({ page }) => {
    const base = server.baseUrl
    await signIn(page, base)
    await page.goto(`${base}/settings/ai`)
    await expect(page.getByRole('heading', { name: 'AI', level: 1 })).toBeVisible({ timeout: 20_000 })
    await page.getByLabel('Provider').selectOption('gemini')
    await expect(page.getByTestId('gemini-model-select')).toBeVisible()
    await expect(page.getByTestId('gemini-model-select')).toHaveValue('gemini-helium')
    await expect(page.getByTestId('gemini-billing-note')).toContainText('paid Google Cloud project')

    // Selecting Custom model keeps the dropdown on __custom__ and reveals the input even while empty
    await page.getByTestId('gemini-model-select').selectOption('__custom__')
    await expect(page.getByTestId('gemini-model-select')).toHaveValue('__custom__')
    await expect(page.getByTestId('gemini-custom-model-wrap')).toBeVisible()
    await expect(page.getByLabel('Custom model id')).toHaveValue('')
    await page.getByLabel('Custom model id').fill('gemini-custom-preview')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Saved.')).toBeVisible({ timeout: 20_000 })

    // Reloading preserves Custom model selection and custom model id
    await page.reload()
    await expect(page.getByTestId('gemini-model-select')).toHaveValue('__custom__', { timeout: 20_000 })
    await expect(page.getByTestId('gemini-custom-model-wrap')).toBeVisible()
    await expect(page.getByLabel('Custom model id')).toHaveValue('gemini-custom-preview')
  })
})
