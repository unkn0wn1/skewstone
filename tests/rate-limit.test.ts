import { beforeEach, describe, expect, it } from 'vitest'
import { BoundedRateLimiter, MAX_BUCKETS, hit, rateLimitBucketCount, resetRateLimits } from '../server/utils/rate-limit'

describe('rate limiter', () => {
  beforeEach(() => {
    resetRateLimits()
  })

  it('enforces per-key limits within a window and resets after expiry', () => {
    const start = 1_000_000
    expect(hit('ip:1', 3, 60_000, start)).toBe(true)
    expect(hit('ip:1', 3, 60_000, start + 100)).toBe(true)
    expect(hit('ip:1', 3, 60_000, start + 200)).toBe(true)
    expect(hit('ip:1', 3, 60_000, start + 300)).toBe(false)
    // Another key is unaffected.
    expect(hit('ip:2', 3, 60_000, start + 300)).toBe(true)
    // After the window expires, the first key resets cleanly.
    expect(hit('ip:1', 3, 60_000, start + 60_000)).toBe(true)
    expect(hit('ip:1', 3, 60_000, start + 60_001)).toBe(true)
    expect(hit('ip:1', 3, 60_000, start + 60_002)).toBe(true)
    expect(hit('ip:1', 3, 60_000, start + 60_003)).toBe(false)
  })

  it('strictly caps bucket count at MAX_BUCKETS under unique-key floods and evicts oldest entries down to 90%', () => {
    const now = 2_000_000
    for (let i = 0; i < MAX_BUCKETS; i++) {
      expect(hit(`flood:${i}`, 5, 60_000, now)).toBe(true)
    }
    expect(rateLimitBucketCount()).toBe(MAX_BUCKETS)

    // Inserting one more key triggers eviction to 90% (9,000) before inserting -> 9,001.
    expect(hit(`flood:${MAX_BUCKETS}`, 5, 60_000, now)).toBe(true)
    expect(rateLimitBucketCount()).toBe(Math.floor(MAX_BUCKETS * 0.9) + 1)

    // Continue flooding past 15,000 distinct keys; size must never exceed MAX_BUCKETS.
    for (let i = MAX_BUCKETS + 1; i < 15_000; i++) {
      expect(hit(`flood:${i}`, 5, 60_000, now)).toBe(true)
      expect(rateLimitBucketCount()).toBeLessThanOrEqual(MAX_BUCKETS)
    }

    // Recent keys remain tracked accurately.
    const recentKey = 'flood:14999'
    expect(hit(recentKey, 2, 60_000, now)).toBe(true)
    expect(hit(recentKey, 2, 60_000, now)).toBe(false)
  })

  it('sweeps expired entries before evicting active entries when hitting capacity', () => {
    const limiter = new BoundedRateLimiter(100)
    const start = 3_000_000
    // Insert 50 short-lived keys and 50 long-lived keys.
    for (let i = 0; i < 50; i++) limiter.hit(`short:${i}`, 5, 1_000, start)
    for (let i = 0; i < 50; i++) {
      limiter.hit(`long:${i}`, 2, 60_000, start)
      limiter.hit(`long:${i}`, 2, 60_000, start)
    }
    expect(limiter.size).toBe(100)

    // After short-lived keys expire, adding a new key sweeps the 50 expired keys and preserves long-lived keys.
    expect(limiter.hit('fresh:0', 5, 60_000, start + 2_000)).toBe(true)
    expect(limiter.size).toBe(51)
    expect(limiter.count('long:0', start + 2_000)).toBe(2)
    expect(limiter.hit('long:0', 2, 60_000, start + 2_000)).toBe(false)
  })

  it('deletes expired entries on count() read and handles repeated active hits at capacity without growing', () => {
    const limiter = new BoundedRateLimiter(20)
    const start = 4_000_000
    for (let i = 0; i < 20; i++) limiter.hit(`k:${i}`, 3, 1_000, start)
    expect(limiter.size).toBe(20)
    // Repeated hits on existing active keys stay within cap.
    expect(limiter.hit('k:0', 3, 1_000, start + 500)).toBe(true)
    expect(limiter.hit('k:0', 3, 1_000, start + 500)).toBe(true)
    expect(limiter.hit('k:0', 3, 1_000, start + 500)).toBe(false)
    expect(limiter.size).toBe(20)
    // Reading count after expiry returns 0 and removes the stale bucket.
    expect(limiter.count('k:0', start + 1_000)).toBe(0)
    expect(limiter.size).toBe(19)
  })
})
