import type Database from 'better-sqlite3'
import { OAuthClientMetadataSchema } from '@modelcontextprotocol/sdk/shared/auth.js'
import { followSafely, readCapped, type Resolver, defaultResolver } from '../net-guard'
import { hit } from '../../utils/rate-limit'
import { acceptableRedirect } from './redirect'
import { cimdCached, saveCimd } from './store'

const CAP = 64 * 1024
let resolver: Resolver = defaultResolver
let fetchImpl: typeof fetch = globalThis.fetch

/** Tests point this at a fake DNS so a document fetch never leaves the machine. */
export function setCimdResolver(next: Resolver | null): void {
  resolver = next ?? defaultResolver
}

/** Tests substitute a fetch that never dials the network. */
export function setCimdFetch(next: typeof fetch | null): void {
  fetchImpl = next ?? globalThis.fetch
}

export interface CimdClient {
  clientId: string
  clientName: string | null
  redirectUris: string[]
}

function cacheUntil(header: string | null, now: Date): string {
  const match = /max-age=(\d+)/i.exec(header ?? '')
  const seconds = Math.min(match ? Number(match[1]) : 0, 3600)
  return new Date(now.getTime() + seconds * 1000).toISOString()
}

function readDocument(body: string, url: string): CimdClient | null {
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(body) as Record<string, unknown>
  } catch {
    return null
  }
  if (raw.client_id !== url) return null
  const method = raw.token_endpoint_auth_method
  if (method !== undefined && method !== 'none') return null
  const parsed = OAuthClientMetadataSchema.safeParse(raw)
  const listed = parsed.success ? parsed.data.redirect_uris.map(String) : Array.isArray(raw.redirect_uris) ? raw.redirect_uris.map(String) : []
  const redirectUris = listed.filter(acceptableRedirect)
  if (!redirectUris.length || redirectUris.length !== listed.length) return null
  const name = typeof raw.client_name === 'string' ? raw.client_name.slice(0, 120) : null
  return { clientId: url, clientName: name, redirectUris }
}

async function loadDocument(url: string, now: Date, install: Database.Database): Promise<string | null> {
  const { res } = await followSafely(url, { fetch: fetchImpl, resolve: resolver, allowPrivate: false, timeoutMs: 5000, maxRedirects: 2 })
  if (!res.ok) return null
  const text = (await readCapped(res, CAP)).toString('utf8')
  const expires = cacheUntil(res.headers.get('cache-control'), now)
  if (expires > now.toISOString()) saveCimd(install, url, text, expires)
  return text
}

/** Fetch a Client ID Metadata Document. A private address or a mismatched client_id is a failed client. */
export async function fetchCimd(install: Database.Database, url: string, ip: string, now: Date): Promise<CimdClient | null> {
  const cached = cimdCached(install, url, now)
  if (cached) return readDocument(cached, url)
  if (!hit(`oauth-cimd:${ip || 'unknown'}`, 30, 60 * 60 * 1000, now.getTime())) return null
  try {
    const text = await loadDocument(url, now, install)
    return text ? readDocument(text, url) : null
  } catch {
    return null
  }
}
