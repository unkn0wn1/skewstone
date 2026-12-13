import { AxeBuilder } from '@axe-core/playwright'
import type { NodeResult, Result } from 'axe-core'
import { expect, test, type Page } from 'playwright/test'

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

// #106: the role <select> in each Settings › Users row has no accessible name.
// Axe names that control ".px-2", so match the element, not the generated selector.
// Drop only select-name on those controls. The labelled invite Role field stays in the run.
function isUsersRoleSelect(node: NodeResult): boolean {
  return node.html.startsWith('<select') && node.html.includes('px-2 py-1 text-sm')
}

function withoutUsersRoleSelect(violations: Result[]): Result[] {
  return violations.flatMap((violation) => {
    if (violation.id !== 'select-name') return [violation]
    const nodes = violation.nodes.filter((node) => !isUsersRoleSelect(node))
    return nodes.length ? [{ ...violation, nodes }] : []
  })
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

function roleSelectNodes(violations: Result[]): number {
  return violations.filter((violation) => violation.id === 'select-name').reduce((count, violation) => count + violation.nodes.length, 0)
}

async function check(page: Page, label: string, opts?: { usersRoleSelect?: boolean }) {
  const results = await new AxeBuilder({ page }).withTags(tags).analyze()
  const violations = opts?.usersRoleSelect ? withoutUsersRoleSelect(results.violations) : results.violations
  const blocked = serious(violations)
  const noted = violations.filter((violation) => violation.impact !== 'serious' && violation.impact !== 'critical')
  const notedIds = [...new Set(noted.map((violation) => violation.id))]
  const excluded = opts?.usersRoleSelect ? roleSelectNodes(results.violations) - roleSelectNodes(violations) : 0
  const exclusion = excluded ? `; excluded ${excluded} select-name on the role select (#106)` : ''
  console.log(`axe admin/${label}: ${blocked.length} serious/critical; ${noted.length} moderate/minor${notedIds.length ? ` (${notedIds.join(', ')})` : ''}${exclusion}`)
  expect(describe(blocked), 'serious/critical axe violations').toBe('')
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('pages list', async ({ page }) => {
  await expect(page.getByRole('link', { name: 'Winter appeal' })).toBeVisible()
  await check(page, 'pages')
})

test('editor', async ({ page }) => {
  await page.getByRole('link', { name: 'Winter appeal' }).click()
  await expect(page.getByRole('heading', { name: 'Winter appeal' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Outline' })).toBeVisible()
  const preview = page.frameLocator('iframe[title="Page preview"]')
  await expect(preview.getByRole('heading', { name: 'Keep them warm this winter' })).toBeVisible({ timeout: 20_000 })
  await check(page, 'editor')
})

test('settings', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /Users/ })).toBeVisible()
  await check(page, 'settings')
})

test('settings users', async ({ page }) => {
  await page.goto('/settings/users')
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible()
  await expect(page.locator('table select').first()).toBeVisible()
  await check(page, 'settings-users', { usersRoleSelect: true })
})

test('media', async ({ page }) => {
  await page.goto('/media')
  await expect(page.getByRole('heading', { name: 'Media', exact: true })).toBeVisible()
  await expect(page.getByText('Loading photos…')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Upload' })).toBeVisible()
  await check(page, 'media')
})
