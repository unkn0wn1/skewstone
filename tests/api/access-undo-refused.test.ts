// Access settings (users, roles, the operator flag, invites and tokens) are not undoable. Over REST, undoing a user change
// that an older version recorded as a snapshot is refused with a clear error and changes nothing.
import Database from 'better-sqlite3'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { ADMIN_EMAIL, PASSWORD, startServer, type TestServer } from './server'

let server: TestServer
let admin: Client

beforeAll(async () => {
  server = await startServer()
  admin = new Client(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)
}, 60_000)

afterAll(async () => {
  await server?.stop()
})

describe('undoing a user change over REST', () => {
  it('records no undoable change, and refuses to undo an older recorded one without changing anything', async () => {
    const invited = await admin.post('/users', { email: 'rest-undo@example.org', name: 'Rest Undo', role: 'designer', active: true })
    expect(invited.status).toBe(200)
    const userId = invited.body.user.id as string
    expect((await admin.patch('/users/' + userId, { role: 'publisher' })).status).toBe(200)

    const listed = (await admin.get('/agent/changes?status=published&limit=50')).body.changes as { title: string }[]
    expect(listed.filter((c) => c.title === 'update_user' || c.title === 'invite_user')).toHaveLength(0)

    // A snapshot row as an older version wrote it.
    const db = new Database(join(server.dir, 'sitebuilder.db'))
    const me = (await admin.get('/auth/me')).body.user as { id: string }
    const site = db.prepare('SELECT site_id AS s FROM users WHERE id = ?').get(userId) as { s: string }
    const now = new Date().toISOString()
    db.prepare(
      "INSERT INTO changes (id, site_id, token_id, session_id, owner_user_id, kind, title, reason, status, targets, snapshot, undo_of, created_at, updated_at, applied_at, published_at) VALUES (?, ?, NULL, NULL, ?, 'snapshot', 'update_user', 'Older change.', 'published', '[]', ?, NULL, ?, ?, ?, ?)",
    ).run('chg_old_rest_user', site.s, me.id, JSON.stringify({ op: 'update_user', input: { user_id: userId }, before: { userId, role: 'designer', isOperator: false, status: 'active' } }), now, now, now, now)
    db.close()

    const undo = await admin.post('/agent/changes/chg_old_rest_user/undo', { reason: 'Put the role back.' })
    expect(undo.status).toBe(409)
    expect(undo.body.error.message).toMatch(/cannot be undone/)
    expect(undo.body.error.message).toMatch(/audit log/)

    const list = (await admin.get('/users')).body.items as { id: string; role: string }[]
    expect(list.find((u) => u.id === userId)?.role).toBe('publisher')
    const check = new Database(join(server.dir, 'sitebuilder.db'), { readonly: true })
    expect((check.prepare('SELECT status FROM changes WHERE id = ?').get('chg_old_rest_user') as { status: string }).status).toBe('published')
    check.close()
  })
})
