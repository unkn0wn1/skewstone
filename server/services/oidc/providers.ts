// Install-wide OpenID Connect providers. Secrets stay in install_secrets. No permission checks.
import { decryptSecret, encryptSecret, secretKeyFromEnv } from '../auth'
import { audit } from '../audit'
import type { ActingAs, ServiceCtx } from '../context'
import { demoMode } from '../demo-mode'
import { AppError } from '../errors'
import { newId } from '../../../shared/ids'
import { installDb } from '../../repos/install-link'
import { deleteInstallSecret, hasInstallSecret, readInstallSecret, writeInstallSecret } from '../../repos/install-secrets'
import { readInstallSetting, writeInstallSetting } from '../../repos/install-settings'
import { deleteOidcProviderRow, findOidcProvider, insertOidcProvider, listOidcProviders, updateOidcProviderRow, type OidcProviderRow } from '../../repos/oidc-providers'
import { discoverIssuer, type DiscoveryResult } from './discovery'
import { assertProviderKeepsSignIn, assertRequiredDomainsSafe } from './required'

const REQUIRED_KEY = 'oidc.required_domains'
const DEFAULT_SCOPES = 'openid email profile'

export interface OidcProviderView {
  id: string
  displayName: string
  issuer: string
  clientId: string
  scopes: string
  allowedDomains: string[]
  createAccounts: boolean
  trustEmail: boolean
  enabled: boolean
  entraTenant: string | null
  requireHd: boolean
  clientSecretSet: boolean
}

export interface OidcListView {
  providers: OidcProviderView[]
  requiredDomains: string[]
  callbackUrl: string | null
  originSet: boolean
}

export interface OidcWrite {
  displayName?: string
  issuer?: string
  clientId?: string
  clientSecret?: string
  scopes?: string
  allowedDomains?: string[]
  createAccounts?: boolean
  trustEmail?: boolean
  enabled?: boolean
}

function installOf(ctx: ServiceCtx) {
  return installDb(ctx.db)
}

function secretName(id: string): string {
  return `oidc:${id}:client_secret`
}

function secretKey(): Buffer {
  try {
    return secretKeyFromEnv(process.env.SITEBUILDER_SECRET_KEY)
  } catch {
    throw new AppError('not_set_up', 'SITEBUILDER_SECRET_KEY is not set on the server, so a sign-in provider cannot be saved yet.')
  }
}

function refuseDemoWrite(): void {
  if (demoMode()) throw new AppError('forbidden', 'The demo cannot change company sign-in.')
}

export function oidcCallbackUrl(): string | null {
  const origin = process.env.SITEBUILDER_ORIGIN?.replace(/\/$/, '')
  if (!origin) return null
  return `${origin}/api/v1/auth/oidc/callback`
}

function viewOf(ctx: ServiceCtx, row: OidcProviderRow): OidcProviderView {
  return {
    id: row.id,
    displayName: row.displayName,
    issuer: row.issuer,
    clientId: row.clientId,
    scopes: row.scopes,
    allowedDomains: row.allowedDomains,
    createAccounts: row.createAccounts,
    trustEmail: row.trustEmail,
    enabled: row.enabled,
    entraTenant: row.entraTenant,
    requireHd: row.requireHd,
    clientSecretSet: hasInstallSecret(installOf(ctx), secretName(row.id)),
  }
}

function cleanDomains(raw: string[] | undefined, required: boolean): string[] {
  const domains = [...new Set((raw ?? []).map((item) => item.trim().toLowerCase()).filter(Boolean))]
  if (required && domains.length === 0) throw new AppError('validation_failed', 'Name at least one allowed email domain.', [{ path: 'allowed_domains', message: 'At least one domain is required.' }])
  for (const domain of domains) {
    if (domain !== 'localhost' && (domain.includes('@') || domain.includes('/') || !/^[a-z0-9][a-z0-9.-]*\.[a-z0-9.-]+$/.test(domain))) {
      throw new AppError('validation_failed', `That is not an email domain: ${domain}.`, [{ path: 'allowed_domains', message: 'Use a domain such as example.org.' }])
    }
  }
  return domains
}

function cleanScopes(raw: string | undefined): string {
  const scopes = (raw ?? DEFAULT_SCOPES).trim().split(/\s+/).filter(Boolean)
  if (!scopes.includes('openid')) throw new AppError('validation_failed', 'Scopes must include openid.', [{ path: 'scopes', message: 'Include openid.' }])
  return scopes.join(' ')
}

function readRequired(ctx: ServiceCtx): string[] {
  const raw = readInstallSetting(installOf(ctx), REQUIRED_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function listOidcConfig(ctx: ServiceCtx): OidcListView {
  const origin = process.env.SITEBUILDER_ORIGIN?.replace(/\/$/, '') || null
  return {
    providers: listOidcProviders(installOf(ctx)).map((row) => viewOf(ctx, row)),
    requiredDomains: readRequired(ctx),
    callbackUrl: oidcCallbackUrl(),
    originSet: !!origin,
  }
}

export function getOidcProvider(ctx: ServiceCtx, id: string): OidcProviderView {
  const row = findOidcProvider(installOf(ctx), id)
  if (!row) throw new AppError('not_found', 'There is no sign-in provider with that id.')
  return viewOf(ctx, row)
}

function applyDiscovery(row: OidcProviderRow, found: DiscoveryResult): void {
  row.issuer = found.issuer
  row.entraTenant = found.entraTenant
  row.requireHd = found.requireHd
}

function refuseTrustEmail(trustEmail: boolean, entraTenant: string | null): void {
  if (trustEmail && !entraTenant) {
    throw new AppError('validation_failed', 'Trust email is only for a single-tenant Microsoft issuer.', [{ path: 'trust_email', message: 'Only for a single-tenant Microsoft issuer.' }])
  }
}

export async function createOidcProvider(ctx: ServiceCtx, actor: ActingAs, input: Required<Pick<OidcWrite, 'displayName' | 'issuer' | 'clientId' | 'clientSecret' | 'allowedDomains'>> & OidcWrite): Promise<OidcProviderView> {
  refuseDemoWrite()
  const key = secretKey()
  const domains = cleanDomains(input.allowedDomains, true)
  const found = await discoverIssuer(input.issuer)
  const now = ctx.now().toISOString()
  const row: OidcProviderRow = {
    id: newId('oidcProvider', ctx.now().getTime()),
    displayName: input.displayName.trim(),
    issuer: found.issuer,
    clientId: input.clientId.trim(),
    scopes: cleanScopes(input.scopes),
    allowedDomains: domains,
    createAccounts: !!input.createAccounts,
    trustEmail: !!input.trustEmail,
    enabled: input.enabled !== false,
    entraTenant: found.entraTenant,
    requireHd: found.requireHd,
    createdAt: now,
    updatedAt: now,
  }
  if (!row.displayName) throw new AppError('validation_failed', 'Enter a display name.', [{ path: 'display_name', message: 'Required.' }])
  if (!row.clientId) throw new AppError('validation_failed', 'Enter the client id.', [{ path: 'client_id', message: 'Required.' }])
  refuseTrustEmail(row.trustEmail, row.entraTenant)
  insertOidcProvider(installOf(ctx), row)
  writeInstallSecret(installOf(ctx), secretName(row.id), encryptSecret(key, input.clientSecret))
  audit(ctx, actor, 'oidc.provider_created', { type: 'install', id: row.id }, { displayName: row.displayName, issuer: row.issuer, requireHd: row.requireHd, entraTenant: row.entraTenant })
  return viewOf(ctx, row)
}

export async function updateOidcProvider(ctx: ServiceCtx, actor: ActingAs, id: string, input: OidcWrite): Promise<OidcProviderView> {
  refuseDemoWrite()
  const current = findOidcProvider(installOf(ctx), id)
  if (!current) throw new AppError('not_found', 'There is no sign-in provider with that id.')
  const next: OidcProviderRow = { ...current, allowedDomains: [...current.allowedDomains] }
  if (input.displayName !== undefined) next.displayName = input.displayName.trim()
  if (input.clientId !== undefined) next.clientId = input.clientId.trim()
  if (input.scopes !== undefined) next.scopes = cleanScopes(input.scopes)
  if (input.allowedDomains !== undefined) next.allowedDomains = cleanDomains(input.allowedDomains, true)
  if (input.createAccounts !== undefined) next.createAccounts = input.createAccounts
  if (input.trustEmail !== undefined) next.trustEmail = input.trustEmail
  if (input.enabled !== undefined) next.enabled = input.enabled
  if (current.enabled && next.enabled === false) assertProviderKeepsSignIn(ctx, id, 'disable')
  if (input.issuer !== undefined && input.issuer.trim() !== current.issuer) {
    applyDiscovery(next, await discoverIssuer(input.issuer.trim()))
  }
  if (!next.displayName) throw new AppError('validation_failed', 'Enter a display name.', [{ path: 'display_name', message: 'Required.' }])
  if (!next.clientId) throw new AppError('validation_failed', 'Enter the client id.', [{ path: 'client_id', message: 'Required.' }])
  refuseTrustEmail(next.trustEmail, next.entraTenant)
  next.updatedAt = ctx.now().toISOString()
  updateOidcProviderRow(installOf(ctx), next)
  if (input.clientSecret) writeInstallSecret(installOf(ctx), secretName(id), encryptSecret(secretKey(), input.clientSecret))
  audit(ctx, actor, 'oidc.provider_updated', { type: 'install', id }, { displayName: next.displayName, issuer: next.issuer, secret: !!input.clientSecret, enabled: next.enabled })
  return viewOf(ctx, next)
}

export function deleteOidcProvider(ctx: ServiceCtx, actor: ActingAs, id: string): { deleted: true; id: string } {
  refuseDemoWrite()
  const current = findOidcProvider(installOf(ctx), id)
  if (!current) throw new AppError('not_found', 'There is no sign-in provider with that id.')
  assertProviderKeepsSignIn(ctx, id, 'delete')
  deleteOidcProviderRow(installOf(ctx), id)
  deleteInstallSecret(installOf(ctx), secretName(id))
  audit(ctx, actor, 'oidc.provider_deleted', { type: 'install', id }, { displayName: current.displayName, issuer: current.issuer })
  return { deleted: true, id }
}

export function setOidcRequiredDomains(ctx: ServiceCtx, actor: ActingAs, domains: string[]): { requiredDomains: string[] } {
  refuseDemoWrite()
  const cleaned = cleanDomains(domains, false)
  assertRequiredDomainsSafe(ctx, cleaned)
  writeInstallSetting(installOf(ctx), REQUIRED_KEY, JSON.stringify(cleaned), ctx.now())
  audit(ctx, actor, 'oidc.required_domains_set', { type: 'install', id: 'oidc' }, { domains: cleaned })
  return { requiredDomains: cleaned }
}

export async function testOidcDiscovery(ctx: ServiceCtx, input: { providerId?: string; issuer?: string }): Promise<DiscoveryResult> {
  let issuer = input.issuer?.trim() ?? ''
  if (input.providerId) {
    const row = findOidcProvider(installOf(ctx), input.providerId)
    if (!row) throw new AppError('not_found', 'There is no sign-in provider with that id.')
    issuer = row.issuer
  }
  if (!issuer) throw new AppError('validation_failed', 'Name a provider or an issuer URL to test.')
  return discoverIssuer(issuer)
}

/** Decrypt a stored client secret. Used by the sign-in flow in a later change. Never returned by list or get. */
export function readOidcClientSecret(ctx: ServiceCtx, providerId: string): string | null {
  let key: Buffer
  try {
    key = secretKeyFromEnv(process.env.SITEBUILDER_SECRET_KEY)
  } catch {
    return null
  }
  const stored = readInstallSecret(installOf(ctx), secretName(providerId))
  return stored ? decryptSecret(key, stored) : null
}
