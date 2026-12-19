import { AxeBuilder } from '@axe-core/playwright'
import type { NodeResult, Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'
import { cardByTitle, createOwnedPage, openOwnedEditor } from './owned-page'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

function selector(target: NodeResult['target']): string {
  return target.flat().join(' ')
}

function serious(violations: Result[]): Result[] {
  return violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
}

function describe(violations: Result[]): string {
  return violations
    .map((violation) => {
      const where = violation.nodes.map((node) => selector(node.target)).join(', ')
      return `${violation.id} (${violation.impact}): ${violation.help}${where ? ` [${where}]` : ''}`
    })
    .join('\n')
}

async function check(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(tags).analyze()
  const blocked = serious(results.violations)
  const noted = results.violations.filter((violation) => violation.impact !== 'serious' && violation.impact !== 'critical')
  const notedIds = [...new Set(noted.map((violation) => violation.id))]
  console.log(`axe admin/${label}: ${blocked.length} serious/critical; ${noted.length} moderate/minor${notedIds.length ? ` (${notedIds.join(', ')})` : ''}`)
  expect(describe(blocked), 'serious/critical axe violations').toBe('')
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('pages list', async ({ page }) => {
  const owned = await createOwnedPage(page, test.info(), { label: 'List check' })
  await page.goto('/pages')
  await expect(cardByTitle(page, owned.title)).toBeVisible()
  await check(page, 'pages')
})

test('designer', async ({ page }) => {
  await openOwnedEditor(page, test.info(), { label: 'Editor check', hero: true })
  await expect(page.getByRole('button', { name: 'Outline' })).toBeVisible()
  const preview = page.frameLocator('iframe[title="Page preview"]')
  await expect(preview.getByRole('heading', { name: 'Keep them warm this winter', exact: true })).toBeVisible({ timeout: 20_000 })
  await check(page, 'designer')
})

test('settings', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /Users/ })).toBeVisible()
  await check(page, 'settings')
})

test('settings users', async ({ page }) => {
  await page.goto('/settings/users')
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('link', { name: 'Open Global, People' })).toBeVisible()
  await check(page, 'settings-users')
  await page.goto('/global/people')
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByPlaceholder('Search name or email')).toBeVisible()
  await check(page, 'global-people')
})

test('media', async ({ page }) => {
  await page.goto('/media')
  await expect(page.getByRole('heading', { name: 'Media', exact: true })).toBeVisible()
  await expect(page.getByText('Loading photos…')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Upload' })).toBeVisible()
  await check(page, 'media')
})
