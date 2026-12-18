// Accepting an invite to a site other than the first (multisite). The accept call says 200, so the person should end up
// active, able to sign in with the password they chose, and holding their role on that site.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { PASSWORD } from './server'
import { acceptInvite, inviteToHarbour, startMultisite, type Multisite } from './multisite-fixture'

const EMAIL = 'sam@example.org'
let m: Multisite
let id = ''

beforeAll(async () => {
  m = await startMultisite()
  const invited = await inviteToHarbour(m, EMAIL, 'designer')
  id = invited.id
  const accepted = await acceptInvite(m, invited.token)
  expect(accepted.status).toBe(200)
  expect(accepted.body.user.id).toBe(id)
}, 60_000)

afterAll(async () => {
  await m?.server.stop()
})

describe('accepting an invite to a second site', () => {
  it('keeps the person in the site users list, now active, with their role', async () => {
    const list = await m.op.get('/s/harbour/users')
    const sam = (list.body.items as { id: string; status: string; role: string }[]).find((u) => u.id === id)
    expect(sam, 'the invited person is missing from the site users list').toBeDefined()
    expect(sam).toMatchObject({ status: 'active', role: 'designer' })
  })

  it('lets them sign in with the email and password they just set', async () => {
    const signedIn = await new Client(m.server.baseUrl).post('/auth/login', { email: EMAIL, password: PASSWORD })
    expect(signedIn.status).toBe(200)
  })

  it('lets an admin make an AI token for them, which needs them to be active', async () => {
    const made = await m.op.post('/s/harbour/users/' + id + '/tokens', { name: 'Sam AI' })
    expect(made.status).toBe(200)
  })
})
