import type { SiteSettings } from '#shared/settings'

export interface SettingsPayload {
  name: string
  primaryDomain: string | null
  settings: SiteSettings
  secretsSet: Record<string, boolean>
  mail: { transport: 'gmail' | 'outbox' | 'none'; googleConnected: boolean; googleAccount: string | null; from: string | null; mailerInUse?: string; fromRefused?: boolean; googleRedirectUri?: string; googleWorkspaceDomain?: string | null; affordances?: { copyGoogleRedirectUri?: boolean } }
  xaiOauth: { enabled: boolean; connected: boolean; account: string | null }
  /** Present on PATCH only. True when this save queued a rebuild of the live site. */
  rebuilding?: boolean
  /** Set when visitor search is on and no published page has a Search section. */
  searchNotice?: string
}

export function emptyToNull(value: string): string | null {
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}
