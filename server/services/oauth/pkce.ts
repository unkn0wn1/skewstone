// S256, the same check as the SDK's verifyChallenge: SHA-256, base64url, no padding.
import { createHash, timingSafeEqual } from 'node:crypto'

export function s256Challenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

/** Constant-time compare of two strings. A length mismatch still spends a compare and fails. */
export function secretEqual(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  if (a.length !== b.length) {
    timingSafeEqual(b, b)
    return false
  }
  return timingSafeEqual(a, b)
}

export function pkceMatches(verifier: string, challenge: string): boolean {
  return secretEqual(s256Challenge(verifier), challenge)
}
