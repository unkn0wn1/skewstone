import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { acceptableRedirect } from './redirect'
import { fetchCimd, type CimdClient } from './cimd'
import { clientById, insertClient, sweepClients, type OAuthClientRow } from './store'

export interface ResolvedClient {
  clientId: string
  clientName: string | null
  redirectUris: string[]
}

const CIMD = /^https:\/\/[^\s]+\/.+/

export function isCimdId(id: string): boolean {
  if (!CIMD.test(id)) return false
  try {
    const url = new URL(id)
    return url.protocol === 'https:' && url.pathname !== '/' && !url.username && !url.hash
  } catch {
    return false
  }
}

export async function resolveClient(install: Database.Database, clientId: string, ip: string, now: Date): Promise<ResolvedClient | null> {
  if (isCimdId(clientId)) {
    const doc = await fetchCimd(install, clientId, ip, now)
    return doc ? { clientId: doc.clientId, clientName: doc.clientName, redirectUris: doc.redirectUris } : null
  }
  const row = clientById(install, clientId)
  return row ? { clientId: row.clientId, clientName: row.clientName, redirectUris: row.redirectUris } : null
}

export interface RegisterInput {
  redirect_uris?: unknown
  client_name?: unknown
  token_endpoint_auth_method?: unknown
  grant_types?: unknown
  response_types?: unknown
}

export function registerClient(install: Database.Database, body: RegisterInput, ip: string, now: Date): { status: number; body: Record<string, unknown> } {
  sweepClients(install, now)
  const method = body.token_endpoint_auth_method
  if (method !== undefined && method !== 'none') return invalid('token_endpoint_auth_method must be none.')
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : []
  if (!uris.length || uris.some((uri) => !acceptableRedirect(uri))) return invalid('redirect_uris must be https, or http on localhost, 127.0.0.1 or [::1].')
  const grants = Array.isArray(body.grant_types) ? body.grant_types.map(String) : ['authorization_code', 'refresh_token']
  if (grants.some((grant) => grant !== 'authorization_code' && grant !== 'refresh_token')) return invalid('Only authorization_code and refresh_token are supported.')
  const name = typeof body.client_name === 'string' ? body.client_name.trim().slice(0, 120) : null
  const row: OAuthClientRow = { clientId: randomUUID(), clientName: name, redirectUris: uris, createdAt: now.toISOString(), createdIp: ip || null }
  insertClient(install, row)
  return {
    status: 201,
    body: {
      client_id: row.clientId,
      client_id_issued_at: Math.floor(now.getTime() / 1000),
      client_secret_expires_at: 0,
      client_name: name ?? undefined,
      redirect_uris: uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
  }
}

function invalid(description: string) {
  return { status: 400, body: { error: 'invalid_client_metadata', error_description: description } }
}

export type { CimdClient }
