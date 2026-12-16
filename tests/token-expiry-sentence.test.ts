
import { describe, expect, it } from 'vitest'
import { expirySentence } from '../app/utils/agents'

const now = new Date(2026, 11, 17, 12)
const fresh = { editing: false, keepExpiry: true, never: false, days: '90' }

describe('expirySentence', () => {
  it('says when a new key expires, 90 days by default', () => {
    expect(expirySentence(fresh, null, now)).toBe('This key expires in 90 days (17 Mar 2027).')
    expect(expirySentence({ ...fresh, days: '' }, null, now)).toBe('This key expires in 90 days (17 Mar 2027).')
    expect(expirySentence({ ...fresh, days: '1' }, null, now)).toBe('This key expires in 1 day (18 Dec 2026).')
    expect(expirySentence({ ...fresh, days: 30 }, null, now)).toBe('This key expires in 30 days (16 Jan 2027).')
  })

  it('says a key never expires when Does not expire is ticked', () => {
    expect(expirySentence({ ...fresh, never: true }, null, now)).toBe('This key never expires.')
    expect(expirySentence({ editing: true, keepExpiry: false, never: true, days: '' }, '2027-01-01T00:00:00.000Z', now)).toBe('This key never expires.')
  })

  it('shows the stored expiry while an edit keeps it, or when the days box is left empty', () => {
    const edit = { editing: true, keepExpiry: true, never: false, days: '' }
    expect(expirySentence(edit, new Date(2027, 2, 17, 12).toISOString(), now)).toBe('This key expires on 17 Mar 2027.')
    expect(expirySentence(edit, null, now)).toBe('This key never expires.')
    expect(expirySentence({ ...edit, keepExpiry: false, days: '  ' }, null, now)).toBe('This key never expires.')
    expect(expirySentence({ ...edit, keepExpiry: false, days: '7' }, null, now)).toBe('This key expires in 7 days (24 Dec 2026).')
  })

  it('says nothing for a number of days the server would refuse', () => {
    expect(expirySentence({ ...fresh, days: '0' }, null, now)).toBe('')
    expect(expirySentence({ ...fresh, days: 'abc' }, null, now)).toBe('')
    expect(expirySentence({ ...fresh, days: '1.5' }, null, now)).toBe('')
  })
})
