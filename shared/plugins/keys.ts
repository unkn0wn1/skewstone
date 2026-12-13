// Official plugin signing keys. Public keys only.
// 94a55397b13824c3 verifies packages already published.
// 163f93187b8d9a6e signs new packages.
// Both private keys live outside this repository.
import type { OfficialKey } from './signature'

/**
 * Built-in keys that make a package Official.
 * An empty list is valid: every other package is Self-installed until a public key is added.
 */
export const OFFICIAL_KEYS: readonly OfficialKey[] = [
  { id: '94a55397b13824c3', publicKey: 'EZfgHTibbf2fbn3iMx46KHlJBpeLnl/IAti23AGbYSo=' },
  { id: '163f93187b8d9a6e', publicKey: 'WF4ire0Piz9A+eZCjyhJl1nfLYVVrTp8DpuQDJ8eYcs=' },
]
