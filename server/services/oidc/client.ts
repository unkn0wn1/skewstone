// openid-client wrapper: PKCE, authorization URL, code exchange, ID token checks.
import * as oidc from 'openid-client'
import type { OidcProviderRow } from '../../repos/oidc-providers'
import { AppError } from '../errors'
import { discoverIssuer, oidcAllowPrivate, type DiscoveryResult } from './discovery'
import { oidcGuardedFetch } from './http'

const CLOCK_SKEW_SEC = 60

export interface OidcClientHandle {
  config: oidc.Configuration
  discovery: DiscoveryResult
}

function clientAuth(methods: string[], secret: string): oidc.ClientAuth | undefined {
  if (methods.includes('client_secret_post') || methods.length === 0) return undefined
  if (methods.includes('client_secret_basic')) return oidc.ClientSecretBasic(secret)
  return undefined
}

export async function oidcClientFor(provider: OidcProviderRow, secret: string): Promise<OidcClientHandle> {
  const discovery = await discoverIssuer(provider.issuer)
  const metadata: oidc.ServerMetadata = {
    issuer: discovery.issuer,
    authorization_endpoint: discovery.authorizationEndpoint,
    token_endpoint: discovery.tokenEndpoint,
    jwks_uri: discovery.jwksUri,
    token_endpoint_auth_methods_supported: discovery.tokenEndpointAuthMethods,
  }
  const auth = clientAuth(discovery.tokenEndpointAuthMethods, secret)
  const config = auth
    ? new oidc.Configuration(metadata, provider.clientId, { client_secret: secret, [oidc.clockTolerance]: CLOCK_SKEW_SEC }, auth)
    : new oidc.Configuration(metadata, provider.clientId, { client_secret: secret, [oidc.clockTolerance]: CLOCK_SKEW_SEC })
  config[oidc.customFetch] = (url, options) => oidcGuardedFetch(url, { method: options.method, headers: options.headers, body: options.body, redirect: options.redirect, signal: options.signal, duplex: options.duplex })
  config.timeout = 10
  oidc.enableNonRepudiationChecks(config)
  if (oidcAllowPrivate()) oidc.allowInsecureRequests(config)
  return { config, discovery }
}

export function oidcScopes(raw: string): string {
  return raw.split(/\s+/).filter((scope) => scope && scope !== 'offline_access').join(' ')
}

export async function authorizationRedirect(handle: OidcClientHandle, input: { redirectUri: string; scopes: string; state: string; nonce: string; verifier: string }): Promise<string> {
  const challenge = await oidc.calculatePKCECodeChallenge(input.verifier)
  const url = oidc.buildAuthorizationUrl(handle.config, {
    redirect_uri: input.redirectUri,
    scope: oidcScopes(input.scopes),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: input.state,
    nonce: input.nonce,
    response_type: 'code',
  })
  return url.href
}

export async function exchangeOidcCode(handle: OidcClientHandle, currentUrl: URL, input: { verifier: string; state: string; nonce: string }): Promise<Record<string, unknown>> {
  try {
    const tokens = await oidc.authorizationCodeGrant(handle.config, currentUrl, {
      pkceCodeVerifier: input.verifier,
      expectedState: input.state,
      expectedNonce: input.nonce,
      idTokenExpected: true,
    })
    const claims = tokens.claims()
    if (!claims) throw new AppError('unauthenticated', 'The issuer did not return an ID token.')
    return claims as Record<string, unknown>
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError('unauthenticated', 'Company sign-in did not finish.')
  }
}

export function newOidcSecrets(): { state: string; nonce: string; verifier: string; binder: string } {
  return { state: oidc.randomState(), nonce: oidc.randomNonce(), verifier: oidc.randomPKCECodeVerifier(), binder: oidc.randomState() }
}
