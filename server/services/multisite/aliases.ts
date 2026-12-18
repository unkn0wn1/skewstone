// The short agent address (/agent/mcp, /agent/v1/…) is an alias. It is refused only when the install has several
// sites and the request cannot name one: no credential, or a token whose site list is several sites or every site
// the person can open. The body names the per-site address. /agent/s/<slug>/mcp stays the address to give a connector.
const UNPREFIXED_AGENT = /^\/agent\/(mcp|v1)(\/|$)/

export type AgentDoor = 'mcp' | 'v1'

/** mcp or v1 when `path` is an un-prefixed agent URL, otherwise null. A site-scoped /agent/s/… path is null. */
export function unprefixedAgentDoor(path: string): AgentDoor | null {
  const bare = path.split('?')[0] ?? path
  const m = UNPREFIXED_AGENT.exec(bare)
  return m ? (m[1] as AgentDoor) : null
}

/** 410 telling the caller which per-site address to use. */
export function agentAliasRefusal(door: AgentDoor, slug: string | null): { status: 410; body: { error: { code: 'gone'; message: string } } } {
  const where = slug ? `/agent/s/${slug}/${door}` : `/agent/s/<site>/${door}`
  return { status: 410, body: { error: { code: 'gone', message: `This address now needs the site in it. Use ${where} instead.` } } }
}
