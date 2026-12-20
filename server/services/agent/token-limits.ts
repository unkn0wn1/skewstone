export interface RateLimits {
  readPerMinute: number
  writePerMinute: number
  /** Alert threshold: more publishes than this in an hour raises one alert. It does not refuse the publish. */
  publishPerHour: number
  /** Kept so stored token rows stay valid. Publishes are not refused for a daily count. */
  publishPerDay: number
}

export const DEFAULT_LIMITS: RateLimits = { readPerMinute: 120, writePerMinute: 30, publishPerHour: 30, publishPerDay: 30 }

/** Server ceiling. A runaway loop is stopped here; ordinary use never hits it. */
export const PUBLISH_HARD_CEILING_PER_HOUR = 300
