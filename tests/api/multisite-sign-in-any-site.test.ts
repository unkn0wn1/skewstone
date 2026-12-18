// One login for the whole install: anyone with an active membership on any site (or an operator) can sign in, whatever
// their role on site #1, and starts on a site they can open. Nobody gets into a site they do not belong to.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { PASSWORD } from './server'
import { acceptInvite, inviteToHarbour, startMultisite, type Multisite } from './multisite-fixture'

const EMAIL = 'two-sites@example.org'
let m: Multisite
let id = ''
let siteSlug: unknown

async function signedIn(): Promise<Client> {
  const c = new Client(m.server.baseUrl)
  await c.login(EMAIL, PASSWORD)
  return c
}

/** /auth/me as seen from another domain: sign in, then send the cookie with that forwarded Host. */
async function meFromHost(host: string) {
  const login = await fetch(m.server.baseUrl + '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: m.server.baseUrl },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  })
  const cookie = login.headers.getSetCookie().find((c) => c.startsWith('sb_session='))!.split(';')[0]!
  const me = await fetch(m.server.baseUrl + '/api/v1/auth/me', { headers: { cookie, 'x-forwarded-host': host } })
  return (await me.json()) as { landing: string | null }
}

beforeAll(async () => {
  m = await startMultisite({ SITEBUILDER_SITES_ROOT_DOMAIN: 'skewstone.com' })
  for (const [name, slug] of [['Canal', 'canal'], ['Depot', 'depot']]) expect((await m.op.post('/sites', { name, slug })).status).toBe(201)
  // A member of Harbour (by invite) and Canal (added), with no role on the first site, and not on Depot.
  const invited = await inviteToHarbour(m, EMAIL, 'designer')
  id = invited.id
  const accepted = await acceptInvite(m, invited.token)
  expect(accepted.status).toBe(200)
  siteSlug = accepted.body.user.siteSlug
  expect((await m.op.post('/s/canal/users', { email: EMAIL, name: 'x', role: 'publisher' })).status).toBe(200)
}, 60_000)

afterAll(async () => {
  await m?.server.stop()
})

describe('one sign-in for every site', () => {
  it('tells the accepted invite which site it was for, so the page can send them there', () => {
    expect(siteSlug).toBe('harbour')
  })

  it('signs in someone with no role on the first site', async () => {
    const r = await new Client(m.server.baseUrl).post('/auth/login', { email: EMAIL, password: PASSWORD })
    expect(r.status).toBe(200)
    expect(r.body.user).toMatchObject({ id, email: EMAIL, role: 'none', isOperator: false })
  })

  it('answers /auth/me and /sites with only the sites they can open', async () => {
    const c = await signedIn()
    const me = await c.get('/auth/me')
    expect(me.status).toBe(200)
    // The short address is the oldest site they can open (Harbour), not the first site, which they cannot open.
    expect(me.body.user).toMatchObject({ id, email: EMAIL, role: 'designer', isOperator: false })
    expect(me.body.sites.map((s: { slug: string; role: string }) => [s.slug, s.role])).toEqual([['canal', 'publisher'], ['harbour', 'designer']])
    const sites = await c.get('/sites')
    expect(sites.status).toBe(200)
    expect(sites.body.sites.map((s: { slug: string }) => s.slug)).toEqual(['canal', 'harbour'])
  })

  it('starts them on the site of the domain they came in on, else their first site', async () => {
    expect((await meFromHost('harbour.skewstone.com')).landing).toBe('harbour')
    expect((await meFromHost('canal.skewstone.com')).landing).toBe('canal')
    // A domain that is not theirs (Depot) or not a site at all falls back to the oldest site they can open.
    expect((await meFromHost('depot.skewstone.com')).landing).toBe('harbour')
    expect((await meFromHost('unknown.example.net')).landing).toBe('harbour')
  })

  it('lets them work on a site they belong to as the role they hold there', async () => {
    const c = await signedIn()
    const me = await c.get('/s/harbour/auth/me')
    expect(me.status).toBe(200)
    expect(me.body.user).toMatchObject({ id, role: 'designer' })
    expect((await c.get('/s/harbour/pages')).status).toBe(200)
  })

  it('still refuses them the first site and a site they do not belong to', async () => {
    const c = await signedIn()
    const first = ((await m.op.get('/sites')).body.sites as { slug: string; name: string }[]).find((s) => s.name === 'Example charity')!.slug
    // The short address is the landing site they can open. The first site, named in the address, stays hidden.
    expect((await c.get('/pages')).status).toBe(200)
    expect((await c.get(`/s/${first}/pages`)).status).toBe(404)
    expect((await c.get('/s/depot/users')).status).toBe(404)
    expect((await c.get('/s/depot/pages')).status).toBe(404)
  })

  it('signs in an account that is on no site at all, and says so instead of failing', async () => {
    for (const slug of ['harbour', 'canal']) expect((await m.op.patch('/s/' + slug + '/users/' + id, { status: 'deactivated' })).status).toBe(200)
    const c = new Client(m.server.baseUrl)
    const r = await c.post('/auth/login', { email: EMAIL, password: PASSWORD })
    expect(r.status).toBe(200)
    const me = await c.get('/auth/me')
    expect(me.status).toBe(200)
    expect(me.body.user).toMatchObject({ id, email: EMAIL })
    expect(me.body.sites).toEqual([])
    expect(me.body.noSitesMessage).toBe("You're signed in, but you haven't been added to any sites yet. Ask an operator or a site admin to add you.")
    // Signed in, but still no way into any site.
    expect([401, 403]).toContain((await c.get('/users')).status)
    expect((await c.get('/s/harbour/pages')).status).toBe(404)
    // A wrong password is still the ordinary 401.
    expect((await new Client(m.server.baseUrl).post('/auth/login', { email: EMAIL, password: 'wrong-password-entirely' })).status).toBe(401)
  })
})
