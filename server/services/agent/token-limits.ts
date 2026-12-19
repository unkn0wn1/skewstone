export interface RateLimits {
  readPerMinute: number
  writePerMinute: number
  publishPerHour: number
  publishPerDay: number
}

export const DEFAULT_LIMITS: RateLimits = { readPerMinute: 120, writePerMinute: 30, publishPerHour: 10, publishPerDay: 30 }
