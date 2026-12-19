// The login page shows a company sign-in button when an operator has enabled a provider.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'

const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org'
const password = process.env.SEED_ADMIN_PASSWORD ?? 'sb-demo-pass-17'

test('login page shows a provider button when one is enabled', async ({ page }) => {
  const issuer = await new Promise<{ origin: string; close: () => Promise<void> }>((resolve, reject) => {
    const server = createServer((req, res) => {
      const host = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      if (req.url?.includes('/.well-known/openid-configuration')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          issuer: host,
          authorization_endpoint: `${host}/authorize`,
          token_endpoint: `${host}/token`,
          jwks_uri: `${host}/jwks`,
        }))
        return
      }
      res.writeHead(404)
      res.end()
    })
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port
      resolve({
        origin: `http://127.0.0.1:${port}`,
        close: () => new Promise((done, fail) => server.close((err) => err ? fail(err) : done())),
      })
    })
    server.on('error', reject)
  })

  try {
    await page.goto('/login')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })

    const origin = process.env.BASE_URL ?? 'http://127.0.0.1:3010'
    const created = await page.request.post(`${origin}/api/v1/install/oidc`, {
      headers: { origin },
      data: {
        display_name: 'Company',
        issuer: issuer.origin,
        client_id: 'skewstone',
        client_secret: 'e2e-secret',
        allowed_domains: ['example.org'],
        reason: 'The owner asked to add company sign-in.',
      },
    })
    expect(created.ok(), await created.text()).toBeTruthy()

    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 10_000 })
    const button = page.getByRole('link', { name: 'Sign in with Company' })
    await expect(button).toBeVisible({ timeout: 10_000 })
    const href = await button.getAttribute('href')
    expect(href).toBeTruthy()
    const started = await page.request.get(`${origin}${href}`, { maxRedirects: 0 })
    expect(started.status()).toBe(302)
    const setBinder = started.headers()['set-cookie'] ?? ''
    expect(setBinder).toContain('sb_oidc_tx=')
    expect(setBinder.toLowerCase()).toContain('samesite=lax')
    expect(setBinder).toContain('Path=/api/v1/auth/oidc/callback')
    const callback = await page.request.get(`${origin}/api/v1/auth/oidc/callback?code=x&state=y`, { maxRedirects: 0 })
    expect(callback.status()).toBe(302)
    expect(callback.headers().location).toContain('/login?oidc=')
    const cleared = callback.headers()['set-cookie'] ?? ''
    expect(cleared).toMatch(/sb_oidc_tx=;|sb_oidc_tx=.*Max-Age=0/i)
  } finally {
    await issuer.close()
  }
})

test('invite page shows provider buttons when a provider is enabled', async ({ page }) => {
  const issuer = await new Promise<{ origin: string; close: () => Promise<void> }>((resolve, reject) => {
    const server = createServer((req, res) => {
      const host = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      if (req.url?.includes('/.well-known/openid-configuration')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          issuer: host,
          authorization_endpoint: `${host}/authorize`,
          token_endpoint: `${host}/token`,
          jwks_uri: `${host}/jwks`,
        }))
        return
      }
      res.writeHead(404)
      res.end()
    })
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port
      resolve({
        origin: `http://127.0.0.1:${port}`,
        close: () => new Promise((done, fail) => server.close((err) => err ? fail(err) : done())),
      })
    })
    server.on('error', reject)
  })

  try {
    await page.goto('/login')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible({ timeout: 20_000 })

    const origin = process.env.BASE_URL ?? 'http://127.0.0.1:3010'
    const listed = await page.request.get(`${origin}/api/v1/install/oidc`)
    const providers = listed.ok() ? ((await listed.json()) as { providers?: { id: string }[] }).providers ?? [] : []
    if (!providers.length) {
      const created = await page.request.post(`${origin}/api/v1/install/oidc`, {
        headers: { origin },
        data: {
          display_name: 'Company',
          issuer: issuer.origin,
          client_id: 'skewstone',
          client_secret: 'e2e-secret',
          allowed_domains: ['example.org'],
          reason: 'The owner asked to add company sign-in.',
        },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
    }

    const invitee = `invitee-${Date.now()}@example.org`
    const invited = await page.request.post(`${origin}/api/v1/users`, {
      headers: { origin },
      data: { email: invitee, name: 'Invitee', role: 'publisher' },
    })
    expect(invited.ok(), await invited.text()).toBeTruthy()
    const body = await invited.json() as { inviteUrl?: string }
    let token = body.inviteUrl ? new URL(body.inviteUrl, origin).hash.replace(/^#token=/, '') : ''
    const dir = process.env.SITEBUILDER_MAIL_OUTBOX ?? '.data/e2e/outbox'
    for (let i = 0; i < 50 && !token; i++) {
      await page.waitForTimeout(200)
      if (!existsSync(dir)) continue
      const mails = readdirSync(dir)
        .sort()
        .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')) as { to: string; text: string })
        .filter((mail) => mail.to === invitee)
      const last = mails[mails.length - 1]
      token = last ? (/#token=([A-Za-z0-9_-]+)/.exec(last.text)?.[1] ?? '') : ''
    }
    expect(token).not.toBe('')
    await page.goto(`/invite#token=${token}`)
    const inviteButton = page.getByRole('link', { name: 'Sign in with Company' }).first()
    await expect(inviteButton).toBeVisible({ timeout: 10_000 })
    const href = await inviteButton.getAttribute('href')
    expect(href).toContain('invite=')
  } finally {
    await issuer.close()
  }
})
