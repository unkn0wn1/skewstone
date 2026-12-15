// The one expiry rule for agent tokens (ADR 0036). Minting and sign-in both call decideTokenExpiry.
// A missing choice is 90 days from now. null is the deliberate "does not expire", never the default.

/** Days a new token lasts when the minter does not choose. */
export const TOKEN_DEFAULT_EXPIRY_DAYS = 90

const DAY_MS = 86_400_000

export interface TokenExpiryChoice {
  /** An absolute time. null means the token does not expire. */
  expiresAt?: string | null
  /** Days from now. null means the token does not expire. */
  expiresInDays?: number | null
}

/**
 * Decide a token's expiry, and whether that expiry has passed.
 * Minting passes the minter's choice (omit both fields for 90 days).
 * Sign-in passes the stored value: an ISO time, or null when it does not expire.
 * `expired` is refused with the same 401 as a revoked token.
 */
export function decideTokenExpiry(now: Date, choice: TokenExpiryChoice | string | null): { expiresAt: string | null; expired: boolean } {
  let expiresAt: string | null
  if (typeof choice === 'string') {
    expiresAt = choice
  } else if (choice === null || choice.expiresAt === null || choice.expiresInDays === null) {
    expiresAt = null
  } else if (typeof choice.expiresAt === 'string') {
    expiresAt = choice.expiresAt
  } else if (typeof choice.expiresInDays === 'number') {
    expiresAt = new Date(now.getTime() + choice.expiresInDays * DAY_MS).toISOString()
  } else {
    expiresAt = new Date(now.getTime() + TOKEN_DEFAULT_EXPIRY_DAYS * DAY_MS).toISOString()
  }
  const at = expiresAt === null ? Number.POSITIVE_INFINITY : Date.parse(expiresAt)
  return { expiresAt, expired: !(at > now.getTime()) }
}
