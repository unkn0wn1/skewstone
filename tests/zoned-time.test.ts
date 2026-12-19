import { describe, expect, it } from 'vitest'
import { wallInZone, wallIsFolded, zonedWallToUtc } from '../shared/zoned-time'

describe('zoned wall time', () => {
  it('keeps a UTC wall time as that UTC instant', () => {
    const parsed = zonedWallToUtc('UTC', '2026-12-21T09:00')
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.at.toISOString()).toBe('2026-12-21T09:00:00.000Z')
    expect(parsed.folded).toBe(false)
    expect(wallInZone(parsed.at, 'UTC')).toBe('2026-12-21T09:00')
  })

  it('applies a normal offset', () => {
    const parsed = zonedWallToUtc('Europe/London', '2026-07-01T09:00')
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.at.toISOString()).toBe('2026-07-01T08:00:00.000Z')
    expect(parsed.folded).toBe(false)
    expect(wallIsFolded(parsed.at, 'Europe/London')).toBe(false)
  })

  it('rejects a spring-forward gap', () => {
    const parsed = zonedWallToUtc('Europe/London', '2026-03-29T01:30')
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.field).toBe('at')
  })

  it('returns the earlier instant when the clocks fall back', () => {
    const parsed = zonedWallToUtc('Europe/London', '2026-10-25T01:30')
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.at.toISOString()).toBe('2026-10-25T00:30:00.000Z')
    expect(parsed.folded).toBe(true)
    expect(wallIsFolded(parsed.at, 'Europe/London')).toBe(true)
  })

  it('rejects a zone that is not an IANA name', () => {
    const parsed = zonedWallToUtc('Not/AZone', '2026-12-21T09:00')
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.field).toBe('timezone')
  })
})
