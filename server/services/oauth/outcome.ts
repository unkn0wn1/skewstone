export interface OAuthBody {
  error: string
  error_description: string
}

export type OAuthOutcome =
  | { type: 'json'; status: number; body: OAuthBody | Record<string, unknown> }
  | { type: 'redirect'; location: string }

export function jsonError(status: number, error: string, error_description: string): OAuthOutcome {
  return { type: 'json', status, body: { error, error_description } }
}

export function errorRedirect(uri: string, error: string, description: string, state: string | undefined, issuer: string): OAuthOutcome {
  const url = new URL(uri)
  url.searchParams.set('error', error)
  url.searchParams.set('error_description', description)
  if (state) url.searchParams.set('state', state)
  url.searchParams.set('iss', issuer)
  return { type: 'redirect', location: url.toString() }
}

export function successRedirect(uri: string, code: string, state: string | null, issuer: string): string {
  const url = new URL(uri)
  url.searchParams.set('code', code)
  if (state) url.searchParams.set('state', state)
  url.searchParams.set('iss', issuer)
  return url.toString()
}
