// Simple in-memory fixed-window rate limiter (one process per install).
export const MAX_BUCKETS = 10_000

interface Bucket {
  count: number
  resetAt: number
}

export class BoundedRateLimiter {
  private readonly buckets = new Map<string, Bucket>()
  private readonly maxBuckets: number
  private readonly evictTarget: number
  private readonly sweepThreshold: number
  private insertsSinceSweep: number

  constructor(maxBuckets = MAX_BUCKETS) {
    this.maxBuckets = maxBuckets
    this.evictTarget = Math.max(0, Math.floor(maxBuckets * 0.9))
    this.sweepThreshold = Math.max(1, maxBuckets - this.evictTarget)
    this.insertsSinceSweep = this.sweepThreshold
  }

  get size(): number {
    return this.buckets.size
  }

  private ensureCapacity(now: number): void {
    if (this.buckets.size < this.maxBuckets) return
    if (this.insertsSinceSweep >= this.sweepThreshold) {
      for (const [k, v] of this.buckets) {
        if (v.resetAt <= now) this.buckets.delete(k)
      }
      this.insertsSinceSweep = 0
    }
    if (this.buckets.size < this.maxBuckets) return
    for (const k of this.buckets.keys()) {
      if (this.buckets.size <= this.evictTarget) break
      this.buckets.delete(k)
    }
  }

  hit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
    const b = this.buckets.get(key)
    if (!b || b.resetAt <= now) {
      if (b) {
        this.buckets.delete(key)
      } else {
        this.ensureCapacity(now)
        this.insertsSinceSweep++
      }
      this.buckets.set(key, { count: 1, resetAt: now + windowMs })
      return 1 <= limit
    }
    b.count++
    return b.count <= limit
  }

  count(key: string, now = Date.now()): number {
    const b = this.buckets.get(key)
    if (!b) return 0
    if (b.resetAt <= now) {
      this.buckets.delete(key)
      return 0
    }
    return b.count
  }

  clear(): void {
    this.buckets.clear()
    this.insertsSinceSweep = this.sweepThreshold
  }
}

const defaultLimiter = new BoundedRateLimiter(MAX_BUCKETS)

export function hit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  return defaultLimiter.hit(key, limit, windowMs, now)
}

/** Forget all rate-limit buckets (tests). */
export function resetRateLimits(): void {
  defaultLimiter.clear()
}

/** Current number of active buckets in the default limiter (tests/diagnostics). */
export function rateLimitBucketCount(): number {
  return defaultLimiter.size
}
