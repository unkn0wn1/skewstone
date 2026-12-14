// The Users screen's "Last sign-in" column reads last_login_at. On a multisite install a successful sign-in should set it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ADMIN_EMAIL } from './server'
import { startMultisite, type Multisite } from './multisite-fixture'

let m: Multisite

beforeAll(async () => {
  m = await startMultisite() // signs in as the seeded admin
}, 60_000)

afterAll(async () => {
  await m?.server.stop()
})

type Row = { email: string; lastLoginAt: string | null }

describe('last sign-in on a multisite install', () => {
  it('is recorded on the first site after a successful sign-in', async () => {
    const list = await m.op.get('/users')
    const admin = (list.body.items as Row[]).find((u) => u.email === ADMIN_EMAIL)
    expect(admin?.lastLoginAt, 'shown as Never although this person just signed in').toBeTruthy()
  })

  it('is recorded on a second site where the same person is a member', async () => {
    const list = await m.op.get('/s/harbour/users')
    const admin = (list.body.items as Row[]).find((u) => u.email === ADMIN_EMAIL)
    expect(admin?.lastLoginAt, 'shown as Never although this person just signed in').toBeTruthy()
  })
})
