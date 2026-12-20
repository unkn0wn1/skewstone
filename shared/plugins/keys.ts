// Official plugin signing keys. Public keys only.
// 522a79c4eb8a02a4 is the only trusted official key.
// Earlier official keys are no longer trusted.
// The private key lives outside this repository.
import type { OfficialKey } from './signature'

/**
 * Built-in keys that make a package Official.
 * An empty list is valid: every other package is Self-installed until a public key is added.
 */
export const OFFICIAL_KEYS: readonly OfficialKey[] = [
  { id: '522a79c4eb8a02a4', publicKey: 'lmpinZFUAibuCx+73qRP5r95R4XtREFpm4t2DW/jbIY=' },
]
