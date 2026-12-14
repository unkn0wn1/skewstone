// The kit HTML fixtures are rendered at this instant, so Lumenvale's news dates stay put.
export const KIT_FIXTURE_AT = '2026-06-15T12:00:00.000Z'

export function kitFixtureNow(): Date {
  return new Date(KIT_FIXTURE_AT)
}
