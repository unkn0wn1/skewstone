// Wall-clock times in a site's IANA zone. Stored instants stay UTC. No dependency beyond Intl.

const WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/
const HOUR_MS = 3_600_000

export type ZonedParse =
  | { ok: true; at: Date; folded: boolean }
  | { ok: false; field: 'at' | 'timezone'; message: string }

export function isIanaZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

function part(parts: Intl.DateTimeFormatPart[], type: string): string {
  return parts.find((item) => item.type === type)?.value ?? ''
}

function partsAt(utcMs: number, zone: string): Intl.DateTimeFormatPart[] {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs))
}

/** Zone offset at a UTC instant, in milliseconds (positive east of UTC). */
function offsetMs(utcMs: number, zone: string): number {
  const parts = partsAt(utcMs, zone)
  let hour = Number(part(parts, 'hour'))
  let day = Number(part(parts, 'day'))
  if (hour === 24) {
    hour = 0
    day += 1
  }
  const asUtc = Date.UTC(Number(part(parts, 'year')), Number(part(parts, 'month')) - 1, day, hour, Number(part(parts, 'minute')), Number(part(parts, 'second')))
  return asUtc - utcMs
}

/** `YYYY-MM-DDTHH:mm` in the zone. */
export function wallInZone(at: Date, zone: string): string {
  const parts = partsAt(at.getTime(), zone)
  let hour = part(parts, 'hour')
  let day = part(parts, 'day')
  let month = part(parts, 'month')
  let year = part(parts, 'year')
  if (hour === '24') {
    hour = '00'
    const next = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + 1))
    year = String(next.getUTCFullYear())
    month = String(next.getUTCMonth() + 1).padStart(2, '0')
    day = String(next.getUTCDate()).padStart(2, '0')
  }
  return `${year}-${month}-${day}T${hour}:${part(parts, 'minute')}`
}

/** True when this instant is one of two that share a wall time (a clock fall-back). */
export function wallIsFolded(at: Date, zone: string): boolean {
  const wall = wallInZone(at, zone)
  const t = at.getTime()
  const hits = [t - HOUR_MS, t, t + HOUR_MS].filter((ms) => wallInZone(new Date(ms), zone) === wall)
  return hits.length > 1
}

/**
 * Convert a site-local `YYYY-MM-DDTHH:mm` to UTC.
 * A spring-forward gap is refused. A fall-back overlap returns the earlier instant and `folded`.
 */
export function zonedWallToUtc(zone: string, wall: string): ZonedParse {
  if (!isIanaZone(zone)) return { ok: false, field: 'timezone', message: 'Use an IANA time zone name, like Europe/London.' }
  const match = WALL.exec(wall)
  if (!match) return { ok: false, field: 'at', message: 'Use a time like 2026-12-21T09:00.' }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  if (month < 1 || month > 12 || hour > 23 || minute > 59) return { ok: false, field: 'at', message: 'Use a time like 2026-12-21T09:00.' }
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return { ok: false, field: 'at', message: 'Use a time like 2026-12-21T09:00.' }
  }
  const want = Date.UTC(year, month - 1, day, hour, minute)
  let utc = want - offsetMs(want, zone)
  utc = want - offsetMs(utc, zone)
  if (wallInZone(new Date(utc), zone) !== wall) {
    return { ok: false, field: 'at', message: 'That time does not exist in this time zone. The clocks spring forward.' }
  }
  const hits = [utc - HOUR_MS, utc, utc + HOUR_MS].filter((ms) => wallInZone(new Date(ms), zone) === wall)
  const earliest = Math.min(...hits)
  return { ok: true, at: new Date(earliest), folded: hits.length > 1 }
}
