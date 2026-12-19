// POST /auth/invite/check: does an invite link still work? It reads only, so a good link stays good until it is accepted.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { lastEmail, tokenFrom } from './server'
import { acceptInvite, inviteToHarbour, startMultisite, type Multisite } from './multisite-fixture'

let m: Multisite
const anon = () => new Client(m.server.baseUrl)
const check = (token: string) => anon().post('/auth/invite/check', { token })

beforeAll(async () => {
  m = await startMultisite()
}, 60_000)

afterAll(async () => {
  await m?.server.stop()
})

describe('checking an invite link', () => {
  it('says an install.db invite (another site) is valid, without using it up, then refuses it once accepted', async () => {
    const { token } = await inviteToHarbour(m, 'check-harbour@example.org', 'designer')
    expect((await check(token)).body).toEqual({ valid: true, passwordAllowed: true })
    expect((await check(token)).status).toBe(200)
    expect((await acceptInvite(m, token)).status).toBe(200)
    const after = await check(token)
    expect(after.status).toBe(400)
    expect(after.body.error.message).toMatch(/expired or was already used/)
  })

  it('does the same for a first-site invite sent by email', async () => {
    const first = ((await m.op.get('/sites')).body.sites as { slug: string; name: string }[]).find((s) => s.name === 'Example charity')!.slug
    // Name the first site. This session just opened Harbour, so a short address would invite there and send no email.
    expect((await m.op.post(`/s/${first}/users`, { email: 'check-first@example.org', name: 'First', role: 'designer' })).status).toBe(200)
    let token = ''
    for (let i = 0; i < 100 && !token; i++) {
      await new Promise((r) => setTimeout(r, 100))
      try {
        token = tokenFrom(lastEmail(m.server.outbox, 'check-first@example.org').text)
      } catch {}
    }
    expect((await check(token)).body).toEqual({ valid: true, passwordAllowed: true })
    expect((await acceptInvite(m, token)).status).toBe(200)
    expect((await check(token)).status).toBe(400)
  })

  it('refuses a link nobody issued, with the same message as accept', async () => {
    const r = await check('this-token-was-never-issued-by-anyone')
    expect(r.status).toBe(400)
    expect(r.body.error.message).toMatch(/expired or was already used/)
  })
})
