// What a connector can see before it has a token. Pure: no database and no Host header.
const LOCAL = new Set(['localhost', '127.0.0.1'])

/** The public origin, or null when OAuth must stay off. */
export function issuerOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.SITEBUILDER_ORIGIN?.trim()
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.username || url.password || url.search || url.hash) return null
  if (url.pathname !== '/' && url.pathname !== '') return null
  if (url.protocol === 'https:') return url.origin
  if (url.protocol === 'http:' && LOCAL.has(url.hostname)) return url.origin
  return null
}

/** The MCP path this request is for, or null when the door is not an MCP address. */
export function mcpPath(path: string): string | null {
  const bare = path.split('?')[0] ?? ''
  if (/^\/agent\/s\/[^/]+\/mcp$/.test(bare)) return bare
  if (bare === '/agent/mcp') return bare
  return null
}

/** WWW-Authenticate for a resolved MCP address. OAuth is advertised only when the issuer is set. */
export function wwwAuthenticate(path: string, env: NodeJS.ProcessEnv = process.env): string {
  const origin = issuerOrigin(env)
  const resource = mcpPath(path)
  if (!origin || !resource) return 'Bearer realm="sitebuilder-agent"'
  const metadata = `${origin}/.well-known/oauth-protected-resource${resource}`
  return `Bearer error="invalid_token", error_description="Sign in to connect this app.", resource_metadata="${metadata}", scope="read draft"`
}
