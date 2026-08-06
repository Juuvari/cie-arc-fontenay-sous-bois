import { describe, expect, it } from 'vitest'
import {
  formatParisDate,
  formatParisDayMonth,
  formatParisTime,
  parisInstant,
  parisOffsetMs,
  parisParts,
} from '@/lib/paris-time'

const HOUR = 3_600_000

describe('parisOffsetMs', () => {
  it('is +1h in winter', () => {
    expect(parisOffsetMs(new Date('2027-01-15T12:00:00Z'))).toBe(HOUR)
  })

  it('is +2h in summer', () => {
    expect(parisOffsetMs(new Date('2026-07-15T12:00:00Z'))).toBe(2 * HOUR)
  })
})

describe('parisInstant', () => {
  it('maps a winter wall clock to the right instant', () => {
    expect(parisInstant(2027, 1, 15, 18, 0).toISOString()).toBe('2027-01-15T17:00:00.000Z')
  })

  it('maps a summer wall clock to the right instant', () => {
    expect(parisInstant(2026, 7, 15, 18, 0).toISOString()).toBe('2026-07-15T16:00:00.000Z')
  })

  // The spring-forward day is 23 hours long: 02:00–03:00 local does not
  // exist. An 18h00 event that day must still be 18h00.
  it('is correct on the day the clocks go forward', () => {
    expect(parisInstant(2027, 3, 28, 18, 0).toISOString()).toBe('2027-03-28T16:00:00.000Z')
  })

  // The autumn day is 25 hours long: 02:00–03:00 local happens twice.
  it('is correct on the day the clocks go back', () => {
    expect(parisInstant(2026, 10, 25, 18, 0).toISOString()).toBe('2026-10-25T17:00:00.000Z')
  })
})

describe('parisParts', () => {
  it('reports the local wall clock, not UTC', () => {
    expect(parisParts(new Date('2026-07-15T16:00:00Z'))).toEqual({
      year: 2026,
      month: 7,
      day: 15,
      hours: 18,
      minutes: 0,
      weekday: 3,
    })
  })

  it('reports midnight as hour 0, not hour 24', () => {
    // Some ICU builds render hour "24" for midnight under hour12: false.
    expect(parisParts(new Date('2026-07-14T22:00:00Z')).hours).toBe(0)
  })

  it('reports Sunday as ISO weekday 7', () => {
    expect(parisParts(new Date('2026-09-06T12:00:00Z')).weekday).toBe(7)
  })
})

describe('formatting', () => {
  it('formats a time in French club style', () => {
    expect(formatParisTime(new Date('2026-07-15T16:00:00Z'))).toBe('18h00')
  })

  it('formats a full date in French', () => {
    expect(formatParisDate(new Date('2026-07-15T16:00:00Z'))).toBe('mercredi 15 juillet 2026')
  })

  it('formats in Paris time regardless of the process timezone', () => {
    // An instant that is a different calendar day in UTC than in Paris.
    expect(formatParisDate(new Date('2026-07-15T23:30:00Z'))).toBe('jeudi 16 juillet 2026')
  })

  it('uses the French ordinal "1er" for the first of the month', () => {
    // 1 September 2026 is a Tuesday, at 18h00 local = 16h00 UTC.
    expect(formatParisDate(new Date('2026-09-01T16:00:00Z'))).toBe('mardi 1er septembre 2026')
  })

  it('uses the French ordinal "1er" for formatParisDayMonth too', () => {
    expect(formatParisDayMonth(new Date('2026-09-01T16:00:00Z'))).toBe('1er septembre')
  })

  it('does not add an ordinal suffix to other days of the month', () => {
    // 21 September 2026, 18h00 local = 16h00 UTC.
    expect(formatParisDayMonth(new Date('2026-09-21T16:00:00Z'))).toBe('21 septembre')
  })

  it('leaves the year untouched by the ordinal substitution', () => {
    // 11 January 2027 — a year containing a "1" and a day containing two.
    expect(formatParisDate(new Date('2027-01-11T17:00:00Z'))).toBe('lundi 11 janvier 2027')
  })
})
