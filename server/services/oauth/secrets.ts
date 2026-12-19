import { randomBytes } from 'node:crypto'
import { sha256 } from '../auth'

export const CODE_PREFIX = 'sbc_'
export const ACCESS_PREFIX = 'sbo_'
export const REFRESH_PREFIX = 'sbr_'

const SECRET_PREFIX = /sbt_|sbo_|sbr_|sbc_/

export function mintSecret(prefix: string): string {
  return `${prefix}${randomBytes(32).toString('base64url')}`
}

export function hashSecret(secret: string): string {
  return sha256(secret)
}

/** Drop credential material before it can reach a log line or an audit row. */
export function redactSecrets(text: string): string {
  return text.replace(new RegExp(`${SECRET_PREFIX.source}[A-Za-z0-9_-]+`, 'g'), '[redacted]')
}
