// install.db identity_links. Queries only.
import type Database from 'better-sqlite3'

export interface IdentityLinkRow {
  identityId: string
  providerId: string
  issuer: string
  subject: string
  emailAtLink: string
  linkedAt: string
}

const SELECT = `SELECT identity_id AS identityId, provider_id AS providerId, issuer, subject, email_at_link AS emailAtLink, linked_at AS linkedAt FROM identity_links`

export function findIdentityLink(install: Database.Database, issuer: string, subject: string): IdentityLinkRow | undefined {
  return install.prepare(`${SELECT} WHERE issuer = ? AND subject = ?`).get(issuer, subject) as IdentityLinkRow | undefined
}

export function findIdentityLinkForProvider(install: Database.Database, identityId: string, providerId: string): IdentityLinkRow | undefined {
  return install.prepare(`${SELECT} WHERE identity_id = ? AND provider_id = ?`).get(identityId, providerId) as IdentityLinkRow | undefined
}

export function insertIdentityLink(install: Database.Database, row: IdentityLinkRow): void {
  install.prepare(`INSERT INTO identity_links (identity_id, provider_id, issuer, subject, email_at_link, linked_at) VALUES (?, ?, ?, ?, ?, ?)`).run(
    row.identityId, row.providerId, row.issuer, row.subject, row.emailAtLink, row.linkedAt,
  )
}

export function listIdentityLinksFor(install: Database.Database, identityId: string): IdentityLinkRow[] {
  return install.prepare(`${SELECT} WHERE identity_id = ?`).all(identityId) as IdentityLinkRow[]
}
