// The invite page (/invite#token=...) for a link that cannot work: the error should show on load, not after a submit.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Browser, type Page } from 'playwright/test'

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'
const password = 'a-long-e2e-password'

async function signIn(page: Page, email: string, secret: string) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(secret)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })
}

function inviteToken(to: string): string {
  const dir = process.env.SITEBUILDER_MAIL_OUTBOX ?? '.data/e2e/outbox'
  if (!existsSync(dir)) return ''
  const mails = readdirSync(dir)
    .sort()
    .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')) as { to: string; text: string })
    .filter((mail) => mail.to === to)
  const last = mails[mails.length - 1]
  return last ? (/#token=([A-Za-z0-9_-]+)/.exec(last.text)?.[1] ?? '') : ''
}

/** Invite a new person as the admin in `page` and return their one-time token. */
async function invite(page: Page, label: string): Promise<{ email: string; token: string }> {
  const email = `${label}-${Date.now()}@example.org`
  const origin = new URL(page.url()).origin
  const invited = await page.request.fetch('/api/v1/users', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, data: { email, name: label, role: 'designer' } })
  expect(invited.ok(), await invited.text()).toBeTruthy()
  let token = ''
  for (let i = 0; i < 50 && !token; i++) {
    await page.waitForTimeout(200)
    token = inviteToken(email)
  }
  expect(token).not.toBe('')
  return { email, token }
}

async function visitorPage(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage()
}

test.describe('invite page with a link that cannot work', () => {
  let usedToken = ''

  test.beforeAll(async ({ browser }) => {
    const admin = await visitorPage(browser)
    await signIn(admin, adminEmail, adminPassword)
    const { token } = await invite(admin, 'used-link')
    const origin = new URL(admin.url()).origin
    const accepted = await admin.request.fetch('/api/v1/auth/invite/accept', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, data: { token, name: 'Used Link', password } })
    expect(accepted.ok(), await accepted.text()).toBeTruthy()
    usedToken = token
    await admin.context().close()
  })

  test('a used link shows the problem on load and no setup form', async ({ browser }) => {
    const page = await visitorPage(browser)
    await page.goto(`/invite#token=${usedToken}`)
    await expect(page.getByRole('heading', { name: 'Set up your account' })).toBeVisible()
    await expect(page.getByText(/expired or was already used/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByLabel('Your name')).toHaveCount(0)
  })

  test('a link that never existed shows the problem on load and no setup form', async ({ browser }) => {
    const page = await visitorPage(browser)
    await page.goto('/invite#token=this-token-was-never-issued-by-anyone')
    await expect(page.getByRole('heading', { name: 'Set up your account' })).toBeVisible()
    await expect(page.getByText(/expired|already used|not valid|invalid/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByLabel('Your name')).toHaveCount(0)
  })
})
