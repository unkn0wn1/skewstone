// People's access to a site lives in install.db (ADR 0021): the operator flag on the identity, and a membership with a
// role per site. These helpers are the one place that writes it, for site #1 as for any other site.
import type Database from 'better-sqlite3'
import type { Role } from '../../shared/roles'
import type { ServiceCtx } from './context'
import { installOf } from './install-db'
import { syncInstallFromSite } from './multisite/phase1'

type UserStatus = 'invited' | 'active' | 'deactivated'
const MEMBERSHIP_STATUS: Record<UserStatus, 'invited' | 'active' | 'removed'> = { invited: 'invited', active: 'active', deactivated: 'removed' }

function sqliteOf(ctx: ServiceCtx): Database.Database {
  return (ctx.db as unknown as { $client: Database.Database }).$client
}

/** The first write on a site file that install.db has not met yet: record the site (and any person it has never seen). */
function ensureInstallSite(ctx: ServiceCtx, install: Database.Database): void {
  if (install.prepare('SELECT 1 FROM sites WHERE id = ?').get(ctx.siteId)) return
  syncInstallFromSite(sqliteOf(ctx), install, { skipSessions: true, now: ctx.now })
}

/** Write a person's role, operator flag and/or membership status on this site to install.db. */
export function writeAccess(ctx: ServiceCtx, userId: string, patch: { role?: Role; isOperator?: boolean; status?: UserStatus }): void {
  const install = installOf(ctx)
  ensureInstallSite(ctx, install)
  install.transaction(() => {
    if (patch.status !== undefined) install.prepare('UPDATE identities SET status = ? WHERE id = ?').run(patch.status, userId)
    if (patch.isOperator !== undefined) install.prepare('UPDATE identities SET platform_operator = ? WHERE id = ?').run(patch.isOperator ? 1 : 0, userId)
    const existing = install.prepare('SELECT role, status FROM memberships WHERE identity_id = ? AND site_id = ?').get(userId, ctx.siteId) as { role: string; status: string } | undefined
    if (patch.role === 'none') {
      // No content role (an operator only): no membership on this site.
      install.prepare('DELETE FROM memberships WHERE identity_id = ? AND site_id = ?').run(userId, ctx.siteId)
      return
    }
    const status = patch.status ? MEMBERSHIP_STATUS[patch.status] : existing?.status
    if (patch.role) {
      install
        .prepare(`INSERT INTO memberships (identity_id, site_id, role, status, invited_by, created_at) VALUES (?, ?, ?, ?, NULL, ?)
                  ON CONFLICT (identity_id, site_id) DO UPDATE SET role = excluded.role, status = excluded.status`)
        .run(userId, ctx.siteId, patch.role, status ?? 'active', ctx.now().toISOString())
    } else if (existing && status && status !== existing.status) {
      install.prepare('UPDATE memberships SET status = ? WHERE identity_id = ? AND site_id = ?').run(status, userId, ctx.siteId)
    }
  })()
}

/** A person's role and operator flag on this site, from install.db (a removed membership keeps its role). Null when install.db does not know them. */
export function accessOf(ctx: ServiceCtx, userId: string): { role: Role; isOperator: boolean } | null {
  const install = installOf(ctx)
  const identity = install.prepare('SELECT platform_operator FROM identities WHERE id = ?').get(userId) as { platform_operator: number } | undefined
  if (!identity) return null
  const m = install.prepare("SELECT role FROM memberships WHERE identity_id = ? AND site_id = ?").get(userId, ctx.siteId) as { role: Role } | undefined
  return { role: m?.role ?? 'none', isOperator: identity.platform_operator === 1 }
}
