import { describe, expect, it } from 'vitest'
import { DEMO_EMAIL } from '../shared/demo'
import { createUser, getSessionUser } from '../server/services/auth'
import { mintDemoSession } from '../server/services/demo-session'
import { AppError } from '../server/services/errors'
import { setup } from './helpers'

describe('mintDemoSession', () => {
  it('returns a session token for the demo user on a single-site sandbox', () => {
    const s = setup()
    const { user } = createUser(s.ctx, { email: DEMO_EMAIL, name: 'Demo team', role: 'admin', password: 'a-long-test-password' })
    const session = mintDemoSession(s.ctx, null)
    expect(session.token.length).toBeGreaterThan(0)
    expect(getSessionUser(s.ctx, session.token)?.id).toBe(user.id)
  })

  it('throws not_set_up when the demo user is missing', () => {
    const s = setup()
    try {
      mintDemoSession(s.ctx, null)
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).code).toBe('not_set_up')
      expect((error as AppError).message).toBe('Demo user is missing from this sandbox.')
    }
  })
})
