// Inviting someone when the install cannot send email. The Users screen reads the invite response: with no inviteUrl it
// says "They will get an email". When mail is not set up that is false, so the response should carry the link or a warning.
import { existsSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startMultisite, type Multisite } from './multisite-fixture'

let m: Multisite

beforeAll(async () => {
  // An empty outbox variable and NODE_ENV=production (set by startServer) leave no mail transport at all.
  m = await startMultisite({ SITEBUILDER_MAIL_OUTBOX: '' })
}, 60_000)

afterAll(async () => {
  await m?.server.stop()
})

describe('inviting on a multisite install with no outbound mail', () => {
  it('gives the admin the invite link or a warning instead of promising an email', async () => {
    const r = await m.op.post('/users', { email: 'nomail@example.org', name: 'No Mail', role: 'designer' })
    expect(r.status).toBe(200)
    expect(existsSync(m.server.outbox) ? readdirSync(m.server.outbox) : [], 'precondition: no email can be sent').toEqual([])
    const body = r.body as Record<string, unknown>
    const link = typeof body.inviteUrl === 'string' && body.inviteUrl.includes('/invite#token=')
    const warning = typeof body.warning === 'string' || body.emailConfigured === false || body.emailSent === false
    expect(link || warning, 'response promises an email but has no link or warning; keys: ' + Object.keys(body).join(',')).toBe(true)
  })
})
