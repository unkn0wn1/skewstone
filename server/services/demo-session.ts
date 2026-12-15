// Session for the demo user after a sandbox reset. No permission check.
import { DEMO_EMAIL } from '../../shared/demo'
import { findUserByEmail } from '../repos/users'
import { createSession } from './auth'
import type { ServiceCtx } from './context'
import { AppError } from './errors'
import { createInstallSession } from './multisite/install-sessions'
import type { Multisite } from './multisite/state'

export function mintDemoSession(ctx: ServiceCtx, ms: Multisite | null): { token: string; expiresAt: string } {
  if (ms) {
    // A whole-install sandbox signs in through its own install.db.
    const identity = ms.install.prepare('SELECT id FROM identities WHERE email = ?').get(DEMO_EMAIL) as { id: string } | undefined
    if (!identity) throw new AppError('not_set_up', 'Demo user is missing from this sandbox.')
    return createInstallSession(ms.install, identity.id)
  }
  const user = findUserByEmail(ctx.db, ctx.siteId, DEMO_EMAIL)
  if (!user) throw new AppError('not_set_up', 'Demo user is missing from this sandbox.')
  return createSession(ctx, user.id)
}
