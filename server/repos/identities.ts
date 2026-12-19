// install.db identities and memberships. Queries only.
import type Database from 'better-sqlite3'
import type { Role } from '../../shared/roles'

export interface IdentityRow {
  id: string
  email: string
  name: string
  status: 'invited' | 'active' | 'deactivated'
  platformOperator: boolean
  lastLoginAt: string | null
  totp: string | null
}

export interface MembershipRow {
  identityId: string
  siteId: string
  role: Exclude<Role, 'none'>
  status: 'invited' | 'active' | 'removed'
  disabledBy: string | null
  disabledAt: string | null
}

export interface SiteNameRow {
  id: string
  slug: string
  name: string
  status: string
  storageRef: 'legacy' | 'v2'
}

const IDENTITY = `SELECT id, email, name, status, platform_operator AS platformOperator, last_login_at AS lastLoginAt, totp FROM identities`

function identity(row: { id: string; email: string; name: string; status: IdentityRow['status']; platformOperator: number; lastLoginAt: string | null; totp: string | null } | undefined): IdentityRow | undefined {
  if (!row) return undefined
  return { ...row, platformOperator: row.platformOperator === 1 }
}

export function findIdentity(install: Database.Database, id: string): IdentityRow | undefined {
  return identity(install.prepare(`${IDENTITY} WHERE id = ?`).get(id) as Parameters<typeof identity>[0])
}

export function findIdentityByEmail(install: Database.Database, email: string): IdentityRow | undefined {
  return identity(install.prepare(`${IDENTITY} WHERE email = ?`).get(email) as Parameters<typeof identity>[0])
}

export function insertIdentity(install: Database.Database, row: { id: string; email: string; name: string; status: IdentityRow['status']; createdAt: string }): void {
  install.prepare("INSERT INTO identities (id, email, name, password_hash, status, platform_operator, created_at, last_login_at) VALUES (?, ?, ?, NULL, ?, 0, ?, NULL)").run(
    row.id, row.email, row.name, row.status, row.createdAt,
  )
}

export interface IdentityAuthRow {
  id: string
  email: string
  status: IdentityRow['status']
  platformOperator: boolean
  passwordHash: string | null
}

export function listIdentityAuth(install: Database.Database): IdentityAuthRow[] {
  return (install.prepare('SELECT id, email, status, platform_operator AS platformOperator, password_hash AS passwordHash FROM identities').all() as {
    id: string
    email: string
    status: IdentityRow['status']
    platformOperator: number
    passwordHash: string | null
  }[]).map((row) => ({ ...row, platformOperator: row.platformOperator === 1 }))
}

export function listIdentities(install: Database.Database): IdentityRow[] {
  return (install.prepare(`${IDENTITY} ORDER BY name, email, id`).all() as Parameters<typeof identity>[0][]).map((row) => identity(row)!)
}

export function countActiveOperators(install: Database.Database): number {
  return (install.prepare("SELECT COUNT(*) AS n FROM identities WHERE platform_operator = 1 AND status = 'active'").get() as { n: number }).n
}

export function setIdentityStatus(install: Database.Database, id: string, status: IdentityRow['status']): void {
  install.prepare('UPDATE identities SET status = ? WHERE id = ?').run(status, id)
}

export function setOperatorFlag(install: Database.Database, id: string, on: boolean): void {
  install.prepare('UPDATE identities SET platform_operator = ? WHERE id = ?').run(on ? 1 : 0, id)
}

export function clearTotp(install: Database.Database, id: string): void {
  install.prepare('UPDATE identities SET totp = NULL WHERE id = ?').run(id)
}

const MEMBERSHIP = `SELECT identity_id AS identityId, site_id AS siteId, role, status, disabled_by AS disabledBy, disabled_at AS disabledAt FROM memberships`

export function findMembership(install: Database.Database, identityId: string, siteId: string): MembershipRow | undefined {
  return install.prepare(`${MEMBERSHIP} WHERE identity_id = ? AND site_id = ?`).get(identityId, siteId) as MembershipRow | undefined
}

export function listMemberships(install: Database.Database): MembershipRow[] {
  return install.prepare(`${MEMBERSHIP} ORDER BY site_id, identity_id`).all() as MembershipRow[]
}

export function listMembershipsFor(install: Database.Database, identityId: string): MembershipRow[] {
  return install.prepare(`${MEMBERSHIP} WHERE identity_id = ?`).all(identityId) as MembershipRow[]
}

export function listAdminSiteIds(install: Database.Database, identityId: string): string[] {
  return (install.prepare("SELECT site_id AS id FROM memberships WHERE identity_id = ? AND status = 'active' AND role = 'admin'").all(identityId) as { id: string }[]).map((row) => row.id)
}

export function listActiveSiteIds(install: Database.Database, identityId: string): string[] {
  return (install.prepare("SELECT site_id AS id FROM memberships WHERE identity_id = ? AND status = 'active'").all(identityId) as { id: string }[]).map((row) => row.id)
}

export function listSitesNamed(install: Database.Database): SiteNameRow[] {
  return install.prepare("SELECT id, slug, name, status, storage_ref AS storageRef FROM sites WHERE status IN ('active', 'archived') ORDER BY name, id").all() as SiteNameRow[]
}

export function findSiteNamed(install: Database.Database, siteId: string): SiteNameRow | undefined {
  return install.prepare('SELECT id, slug, name, status, storage_ref AS storageRef FROM sites WHERE id = ?').get(siteId) as SiteNameRow | undefined
}

export function identityName(install: Database.Database, id: string): string | null {
  return (install.prepare('SELECT name FROM identities WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? null
}

export function upsertMembership(install: Database.Database, row: { identityId: string; siteId: string; role: Exclude<Role, 'none'>; status: MembershipRow['status']; invitedBy: string | null; createdAt: string }): void {
  install.prepare(`INSERT INTO memberships (identity_id, site_id, role, status, invited_by, created_at, disabled_by, disabled_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)
    ON CONFLICT (identity_id, site_id) DO UPDATE SET role = excluded.role, status = excluded.status, disabled_by = NULL, disabled_at = NULL`)
    .run(row.identityId, row.siteId, row.role, row.status, row.invitedBy, row.createdAt)
}

export function disableMembership(install: Database.Database, identityId: string, siteId: string, disabledBy: string, disabledAt: string): void {
  install.prepare("UPDATE memberships SET status = 'removed', disabled_by = ?, disabled_at = ? WHERE identity_id = ? AND site_id = ?")
    .run(disabledBy, disabledAt, identityId, siteId)
}

export function restoreMembership(install: Database.Database, identityId: string, siteId: string, role?: Exclude<Role, 'none'>): void {
  if (role) {
    install.prepare("UPDATE memberships SET status = 'active', role = ?, disabled_by = NULL, disabled_at = NULL WHERE identity_id = ? AND site_id = ?").run(role, identityId, siteId)
    return
  }
  install.prepare("UPDATE memberships SET status = 'active', disabled_by = NULL, disabled_at = NULL WHERE identity_id = ? AND site_id = ?").run(identityId, siteId)
}

export function deleteMembership(install: Database.Database, identityId: string, siteId: string): void {
  install.prepare('DELETE FROM memberships WHERE identity_id = ? AND site_id = ?').run(identityId, siteId)
}

export function pauseTokensOwnedBy(install: Database.Database, identityId: string, reason: string): void {
  install.prepare("UPDATE agent_tokens SET status = 'paused', paused_reason = ? WHERE identity_id = ? AND status = 'active'").run(reason, identityId)
}

export function listAllTokens(install: Database.Database): {
  id: string
  ownerUserId: string
  name: string
  access: 'read' | 'draft'
  status: 'active' | 'paused' | 'revoked'
  siteIds: string | null
  lastUsedAt: string | null
  kind: string | null
  clientName: string | null
  redirectHost: string | null
  createdSiteId: string
}[] {
  return install.prepare(`SELECT id, identity_id AS ownerUserId, name, access, status, site_ids AS siteIds, last_used_at AS lastUsedAt,
    kind, client_name AS clientName, redirect_host AS redirectHost, created_site_id AS createdSiteId
    FROM agent_tokens ORDER BY created_at DESC, id DESC`).all() as ReturnType<typeof listAllTokens>
}
