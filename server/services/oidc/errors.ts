// Short codes the login page maps to a sentence. Never a provider error string.
export const OIDC_LOGIN_CODES = ['failed', 'refused', 'expired', 'unavailable', 'rate_limited', 'invite', 'invite_mismatch'] as const
export type OidcLoginCode = (typeof OIDC_LOGIN_CODES)[number]

export function oidcLoginPath(code: OidcLoginCode): string {
  return `/login?oidc=${code}`
}
