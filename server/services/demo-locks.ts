// Path locks for the public demo. Official catalogue install may be allowed later.
// Do not edit plugin modules from this file. GET catalogue routes are left alone.

import { demoAgentConfigured } from './demo-agent'

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

type LockRule = {
  /** Matched as exact path or `<prefix>/...` unless `startsWith` is true. */
  prefix: string
  startsWith?: true
  whenAgentDoorClosed?: true
  message: string
}

const PREFIX_LOCKS: readonly LockRule[] = [
  // Every mutating path under /api/v1/plugins, including a future /api/v1/plugins/repository/install.
  { prefix: '/api/v1/plugins', message: 'Plugin installs are turned off on the public demo.' },
  { prefix: '/api/v1/ai', message: 'AI calls are turned off on the public demo.' },
  { prefix: '/api/v1/settings/ai', startsWith: true, message: 'AI settings are turned off on the public demo.' },
  { prefix: '/api/v1/settings/mail', startsWith: true, message: 'Mail settings are turned off on the public demo.' },
  // Tokens are allowed only when the private agent door exists (ADR 0023). Webhooks would send requests out, so they stay off.
  { prefix: '/api/v1/agent/webhook', startsWith: true, message: 'Agent webhooks are turned off on the public demo.' },
  { prefix: '/api/v1/agent/tokens', startsWith: true, whenAgentDoorClosed: true, message: 'Agent tokens are turned off on the public demo.' },
  { prefix: '/api/v1/agent/app-connections', startsWith: true, whenAgentDoorClosed: true, message: 'Agent tokens are turned off on the public demo.' },
  { prefix: '/api/v1/agent/pause', startsWith: true, whenAgentDoorClosed: true, message: 'Agent tokens are turned off on the public demo.' },
  { prefix: '/api/v1/users', message: 'User changes are turned off on the public demo.' },
  { prefix: '/api/v1/auth/totp', startsWith: true, message: 'Two-factor sign-in is turned off on the public demo.' },
  { prefix: '/api/v1/backups', message: 'Backups are turned off on the public demo.' },
  { prefix: '/api/v1/settings/secrets', startsWith: true, message: 'Secrets are turned off on the public demo.' },
  // Multisite: the demo install keeps its two sites and their addresses; DNS is not the visitor's to change.
  { prefix: '/api/v1/domains', message: 'Domain changes are turned off on the public demo.' },
  { prefix: '/api/v1/sites', message: 'Creating sites is turned off on the public demo.' },
  // Direct /api/v1/install/* mutation endpoints.
  { prefix: '/api/v1/install/mail', message: 'Mail settings are turned off on the public demo.' },
  { prefix: '/api/v1/install/oidc', message: 'Company sign-in is turned off on the public demo.' },
  { prefix: '/api/v1/install/people', message: 'User changes are turned off on the public demo.' },
  { prefix: '/api/v1/install/sites', message: 'Site status changes are turned off on the public demo.' },
  { prefix: '/api/v1/install/tokens', whenAgentDoorClosed: true, message: 'Agent tokens are turned off on the public demo.' },
  // Generated /api/v1/manage/* doors (pre-CSRF coverage matching declarative demo policies).
  { prefix: '/api/v1/manage/install/mail', message: 'Mail settings are turned off on the public demo.' },
  { prefix: '/api/v1/manage/install/oidc', message: 'Company sign-in is turned off on the public demo.' },
  { prefix: '/api/v1/manage/install/sites', message: 'Site status changes are turned off on the public demo.' },
  { prefix: '/api/v1/manage/install', message: 'Install changes are turned off on the public demo.' },
  { prefix: '/api/v1/manage/people', message: 'User changes are turned off on the public demo.' },
  { prefix: '/api/v1/manage/users', message: 'User changes are turned off on the public demo.' },
  { prefix: '/api/v1/manage/oidc', message: 'Company sign-in is turned off on the public demo.' },
  { prefix: '/api/v1/manage/backups', message: 'Backups are turned off on the public demo.' },
  { prefix: '/api/v1/manage/ai', message: 'AI calls are turned off on the public demo.' },
  { prefix: '/api/v1/manage/plugins', message: 'Plugin installs are turned off on the public demo.' },
  { prefix: '/api/v1/manage/tokens', whenAgentDoorClosed: true, message: 'Agent tokens are turned off on the public demo.' },
  { prefix: '/api/v1/manage/agents', whenAgentDoorClosed: true, message: 'Agent tokens are turned off on the public demo.' },
  { prefix: '/api/v1/manage/agent-alerts', message: 'Agent webhooks are turned off on the public demo.' },
  { prefix: '/api/v1/manage/mail', message: 'Mail settings are turned off on the public demo.' },
  { prefix: '/api/v1/manage/secrets', message: 'Secrets are turned off on the public demo.' },
  { prefix: '/api/v1/manage/domains', message: 'Domain changes are turned off on the public demo.' },
  { prefix: '/api/v1/manage/sites', message: 'Creating sites is turned off on the public demo.' },
]

function matchesRule(bare: string, rule: LockRule): boolean {
  if (rule.startsWith) return bare.startsWith(rule.prefix)
  return bare === rule.prefix || bare.startsWith(`${rule.prefix}/`)
}

/** A refusal message for a mutating demo request, or null when the request may continue. */
export function demoMutationRefusal(method: string, path: string): string | null {
  if (SAFE.has(method.toUpperCase())) return null
  const bare = path.split('?')[0] ?? path
  for (const rule of PREFIX_LOCKS) {
    if (!matchesRule(bare, rule)) continue
    if (rule.whenAgentDoorClosed && demoAgentConfigured()) return null
    return rule.message
  }
  if (bare.includes('/suggest-alt')) return 'AI suggestions are turned off on the public demo.'
  return null
}
