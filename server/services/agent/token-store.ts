// Agent tokens live in install.db with the person they act as (ADR 0031). A site file keeps a stub row per token, only
// so its foreign keys hold (changes, proposals). The stub's secret_hash is `install:<id>`, which never matches a
// sha-256, and nothing reads rights or status from it.
import type Database from 'better-sqlite3'
import { agentTokens } from '../../db/schema'
import type { ServiceCtx } from '../context'

export interface AgentTokenRow {
  id: string
  /** The identity the token acts as (identities.id, the same id as the person's row in each site file). */
  ownerUserId: string
  name: string
  secretHash: string
  prefix: string
  access: 'read' | 'draft'
  rules: unknown[]
  limits: Record<string, number> | null
  ipAllow: string[] | null
  /** The sites the token may be used on. Null: every site its owner can open. */
  siteIds: string[] | null
  status: 'active' | 'paused' | 'revoked'
  pausedReason: string | null
  expiresAt: string | null
  createdAt: string
  createdBy: string
  createdSiteId: string
  lastUsedAt: string | null
  lastUsedIp: string | null
  revokedAt: string | null
  /** bearer (the default) or an app connection. */
  kind?: 'bearer' | 'oauth'
  clientId?: string | null
  clientName?: string | null
  redirectHost?: string | null
}

const COLUMNS: Record<keyof AgentTokenRow, string> = {
  id: 'id',
  ownerUserId: 'identity_id',
  name: 'name',
  secretHash: 'secret_hash',
  prefix: 'prefix',
  access: 'access',
  rules: 'rules',
  limits: 'limits',
  ipAllow: 'ip_allow',
  siteIds: 'site_ids',
  status: 'status',
  pausedReason: 'paused_reason',
  expiresAt: 'expires_at',
  createdAt: 'created_at',
  createdBy: 'created_by',
  createdSiteId: 'created_site_id',
  lastUsedAt: 'last_used_at',
  lastUsedIp: 'last_used_ip',
  revokedAt: 'revoked_at',
  kind: 'kind',
  clientId: 'client_id',
  clientName: 'client_name',
  redirectHost: 'redirect_host',
}
const JSON_FIELDS = new Set<keyof AgentTokenRow>(['rules', 'limits', 'ipAllow', 'siteIds'])
const SELECT = `SELECT ${Object.entries(COLUMNS).map(([k, c]) => `t.${c} AS "${k}"`).join(', ')} FROM agent_tokens t`

/**
 * Listed on site @site: made there, named in its list, or, with no list, its owner can open that site (an active
 * identity with an active membership there, or a platform operator), as `principalOnSite` decides.
 */
const LISTED_ON = `(t.created_site_id = @site OR EXISTS (SELECT 1 FROM json_each(t.site_ids) WHERE value = @site)
  OR (t.site_ids IS NULL AND EXISTS (SELECT 1 FROM identities i WHERE i.id = t.identity_id AND i.status = 'active'
    AND (i.platform_operator = 1 OR EXISTS (SELECT 1 FROM memberships m WHERE m.identity_id = i.id AND m.site_id = @site AND m.status = 'active')))))`

/** The stub's hash: marks a site-file row as moved, and can never equal a sha-256 hex digest. */
export const stubHash = (id: string) => `install:${id}`

function decode(raw: Record<string, unknown> | undefined): AgentTokenRow | null {
  if (!raw) return null
  const row = { ...raw } as Record<string, unknown>
  for (const k of JSON_FIELDS) row[k] = row[k] == null ? (k === 'rules' ? [] : null) : JSON.parse(row[k] as string)
  row.kind = row.kind === 'oauth' ? 'oauth' : 'bearer'
  row.clientId = (row.clientId as string | null) ?? null
  row.clientName = (row.clientName as string | null) ?? null
  row.redirectHost = (row.redirectHost as string | null) ?? null
  return row as unknown as AgentTokenRow
}

function encode(k: keyof AgentTokenRow, v: unknown): unknown {
  return JSON_FIELDS.has(k) ? (v == null ? (k === 'rules' ? '[]' : null) : JSON.stringify(v)) : v
}

function cell(row: AgentTokenRow, k: keyof AgentTokenRow): unknown {
  if (k === 'kind') return row.kind ?? 'bearer'
  if (k === 'clientId' || k === 'clientName' || k === 'redirectHost') return row[k] ?? null
  return encode(k, row[k])
}

export function tokenById(install: Database.Database, id: string): AgentTokenRow | null {
  return decode(install.prepare(`${SELECT} WHERE t.id = ?`).get(id) as Record<string, unknown> | undefined)
}

export function tokenByHash(install: Database.Database, hash: string): AgentTokenRow | null {
  return decode(install.prepare(`${SELECT} WHERE t.secret_hash = ?`).get(hash) as Record<string, unknown> | undefined)
}

/** Tokens listed on a site: the ones that can reach it, and the ones made on it (so revoked ones stay visible). Newest first. */
export function tokensOnSite(install: Database.Database, siteId: string): AgentTokenRow[] {
  return (install.prepare(`${SELECT} WHERE ${LISTED_ON} ORDER BY t.created_at DESC, t.id DESC`).all({ site: siteId }) as Record<string, unknown>[]).map((r) => decode(r)!)
}

/** True when the token's site list allows this site. With no list, the owner's membership decides (principalOnSite). */
export function usableOn(token: Pick<AgentTokenRow, 'siteIds'>, siteId: string): boolean {
  return token.siteIds === null || token.siteIds.includes(siteId)
}

/** True when the token is listed on (and may be looked up from) this site. */
export function listedOn(install: Database.Database, tokenId: string, siteId: string): boolean {
  return !!install.prepare(`SELECT 1 FROM agent_tokens t WHERE t.id = @id AND ${LISTED_ON}`).get({ id: tokenId, site: siteId })
}

export function insertToken(install: Database.Database, row: AgentTokenRow): void {
  const keys = Object.keys(COLUMNS) as (keyof AgentTokenRow)[]
  install.prepare(`INSERT INTO agent_tokens (${keys.map((k) => COLUMNS[k]).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => cell(row, k)))
}

export function setToken(install: Database.Database, id: string, patch: Partial<Omit<AgentTokenRow, 'id'>>): void {
  const keys = (Object.keys(patch) as (keyof AgentTokenRow)[]).filter((k) => patch[k as keyof typeof patch] !== undefined)
  if (!keys.length) return
  install.prepare(`UPDATE agent_tokens SET ${keys.map((k) => `${COLUMNS[k]} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => encode(k, patch[k as keyof typeof patch])), id)
}

/** Make sure this site file has the token's stub row, so changes and proposals made with it can point at it. */
export function ensureTokenStub(ctx: ServiceCtx, token: AgentTokenRow): void {
  ctx.db
    .insert(agentTokens)
    .values({
      id: token.id,
      siteId: ctx.siteId,
      ownerUserId: token.ownerUserId,
      name: token.name,
      secretHash: stubHash(token.id),
      prefix: token.prefix,
      access: token.access,
      rules: [],
      status: token.status,
      createdAt: token.createdAt,
      createdBy: token.createdBy,
    })
    .onConflictDoNothing({ target: agentTokens.id })
    .run()
}

export interface AdoptResult {
  /** Rows copied into install.db by this run. */
  moved: number
  /** Rows whose owner is not an identity: left as they were. They cannot sign in. */
  orphans: number
}

/**
 * Move a site file's tokens into install.db (ADR 0031), each pinned to the site it was made on, so no token gains a
 * site. Idempotent and restartable: install.db is written first and never overwritten, and a site row becomes a stub
 * only once install.db holds its id. A restored older site file therefore cannot un-revoke or widen a token.
 */
export function adoptSiteTokens(site: Database.Database, install: Database.Database): AdoptResult {
  const hasTable = site.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_tokens'").get()
  if (!hasTable) return { moved: 0, orphans: 0 }
  const rows = site.prepare("SELECT * FROM agent_tokens WHERE secret_hash NOT LIKE 'install:%'").all() as Record<string, string | null>[]
  if (!rows.length) return { moved: 0, orphans: 0 }
  const identity = install.prepare('SELECT 1 FROM identities WHERE id = ?')
  const insert = install.prepare(`INSERT OR IGNORE INTO agent_tokens
    (id, identity_id, name, secret_hash, prefix, access, rules, limits, ip_allow, site_ids, status, paused_reason, expires_at, created_at, created_by, created_site_id, last_used_at, last_used_ip, revoked_at)
    VALUES (@id, @owner_user_id, @name, @secret_hash, @prefix, @access, @rules, @limits, @ip_allow, json_array(@site_id), @status, @paused_reason, @expires_at, @created_at, @created_by, @site_id, @last_used_at, @last_used_ip, @revoked_at)`)
  const held = install.prepare('SELECT 1 FROM agent_tokens WHERE id = ? AND created_site_id = ?')
  const stub = site.prepare('UPDATE agent_tokens SET secret_hash = ? WHERE id = ?')
  let moved = 0
  let orphans = 0
  install.transaction(() => {
    for (const r of rows) {
      if (!identity.get(r.owner_user_id)) {
        orphans++
        continue
      }
      moved += insert.run({ ...r, rules: r.rules ?? '[]' }).changes
    }
  })()
  site.transaction(() => {
    for (const r of rows) if (held.get(r.id, r.site_id)) stub.run(stubHash(r.id!), r.id)
  })()
  return { moved, orphans }
}
