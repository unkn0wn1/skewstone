import type { IconName } from '../components/ui/Icon.vue'

export interface GlobalArea {
  to: string
  label: string
  note: string
  icon: IconName
}

export const GLOBAL_AREAS: GlobalArea[] = [
  { to: '/global/sites', label: 'Sites', note: 'Every site on this install: address, status, last publish, create, archive.', icon: 'globe' },
  { to: '/global/system', label: 'System', note: 'Version, disk, each site\'s queue, last backup, root domain and Cloudflare zone.', icon: 'desktop' },
  { to: '/global/backups', label: 'Backups', note: 'Backup folder, encryption, recent runs and a button to back up now.', icon: 'copy' },
  { to: '/global/people', label: 'People', note: 'Everyone on the install. Open a person for their sites, the operator flag, and account deactivate.', icon: 'users' },
  { to: '/global/tokens', label: 'Tokens', note: 'Bearer tokens and app connections across sites. Pause or revoke one token.', icon: 'sparkles' },
  { to: '/global/mail', label: 'Mail', note: 'The install mailer. A site with no mailer of its own sends through this one.', icon: 'inbox' },
  { to: '/global/sign-in', label: 'Sign-in', note: 'Company sign-in with OpenID Connect. Password remains available.', icon: 'link' },
]
