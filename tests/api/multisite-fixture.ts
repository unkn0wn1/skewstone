// A multisite server with a second site, "Harbour", and the helpers the multisite API tests share.
import { Client } from './client'
import { ADMIN_EMAIL, lastEmail, PASSWORD, startServer, tokenFrom, type TestServer } from './server'

export interface Multisite {
  server: TestServer
  /** Signed in as the seeded admin, who is an operator. */
  op: Client
}

export async function startMultisite(extraEnv: Record<string, string> = {}): Promise<Multisite> {
  const server = await startServer({ SITEBUILDER_MULTISITE: '1', SITEBUILDER_LOGIN_LIMIT: '1000', ...extraEnv })
  const op = new Client(server.baseUrl)
  await op.login(ADMIN_EMAIL, PASSWORD)
  const made = await op.post('/sites', { name: 'Harbour', slug: 'harbour' })
  if (made.status !== 201) throw new Error('create Harbour: ' + made.status)
  return { server, op }
}

/** Invite a new person to Harbour and return their id and the one-time token from the link the admin is shown. */
export async function inviteToHarbour(m: Multisite, email: string, role: 'designer' | 'publisher' | 'admin'): Promise<{ id: string; token: string }> {
  const r = await m.op.post('/s/harbour/users', { email, name: 'Invited Person', role })
  if (r.status !== 200) throw new Error('invite ' + email + ': ' + r.status + ' ' + JSON.stringify(r.body))
  if (r.body.inviteUrl) return { id: r.body.user.id, token: String(r.body.inviteUrl).split('#token=')[1]! }
  // The site has a mailer, so the link is in the outbox rather than the reply.
  let token = ''
  for (let i = 0; i < 100 && !token; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    try {
      token = tokenFrom(lastEmail(m.server.outbox, email).text)
    } catch {
      // The job has not written the message yet.
    }
  }
  if (!token) throw new Error('invite ' + email + ': no link in the reply or the outbox')
  return { id: r.body.user.id, token }
}

export async function acceptInvite(m: Multisite, token: string, password = PASSWORD) {
  return new Client(m.server.baseUrl).post('/auth/invite/accept', { token, name: 'Invited Person', password })
}
