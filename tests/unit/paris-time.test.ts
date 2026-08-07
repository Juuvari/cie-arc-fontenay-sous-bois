import { describe, expect, it } from 'vitest'
import {
  formatParisDate,
  formatParisDayMonth,
  formatParisTime,
  formatParisWhen,
  formatParisWhenCompact,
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

describe('formatParisWhen', () => {
  it('formats a same-day timed event with an end time', () => {
    // 1 September 2026, 18h00–20h30 Paris (16h00–18h30 UTC).
    expect(
      formatParisWhen(
        new Date('2026-09-01T16:00:00Z'),
        new Date('2026-09-01T18:30:00Z'),
        false,
      ),
    ).toBe('mardi 1er septembre 2026 — 18h00 à 20h30')
  })

  it('formats a same-day timed event with no end time', () => {
    expect(formatParisWhen(new Date('2026-09-01T16:00:00Z'), null, false)).toBe(
      'mardi 1er septembre 2026 — 18h00',
    )
  })

  it('formats a same-day all-day event, ignoring any end time', () => {
    expect(
      formatParisWhen(new Date('2026-09-01T16:00:00Z'), new Date('2026-09-01T20:00:00Z'), true),
    ).toBe('mardi 1er septembre 2026')
  })

  it('formats a multi-day timed event as a range naming both dates and times', () => {
    // 15 May 2027, 10h00 Paris -> 15 June 2027, 20h00 Paris.
    expect(
      formatParisWhen(
        new Date('2027-05-15T08:00:00Z'),
        new Date('2027-06-15T18:00:00Z'),
        false,
      ),
    ).toBe('du samedi 15 mai 2027 à 10h00 au mardi 15 juin 2027 à 20h00')
  })

  it('formats a multi-day all-day event, dropping the redundant first year', () => {
    expect(
      formatParisWhen(
        new Date('2027-05-15T00:00:00Z'),
        new Date('2027-06-15T00:00:00Z'),
        true,
      ),
    ).toBe('du samedi 15 mai au mardi 15 juin 2027')
  })

  it('keeps both years when a multi-day all-day event crosses a new year', () => {
    expect(
      formatParisWhen(
        new Date('2026-12-20T00:00:00Z'),
        new Date('2027-01-05T00:00:00Z'),
        true,
      ),
    ).toBe('du dimanche 20 décembre 2026 au mardi 5 janvier 2027')
  })

  it('treats an event crossing midnight in Paris as a two-day range, not same-day', () => {
    // 23h00 Paris on 14 July 2026 (21h00 UTC) to 01h00 Paris on 15 July
    // (23h00 UTC the same day, 13/07 in UTC terms) — a naive UTC-day
    // comparison would call this same-day; the Paris civil dates differ.
    expect(
      formatParisWhen(new Date('2026-07-14T21:00:00Z'), new Date('2026-07-14T23:00:00Z'), false),
    ).toBe('du mardi 14 juillet 2026 à 23h00 au mercredi 15 juillet 2026 à 01h00')
  })
})

describe('formatParisWhenCompact', () => {
  it('shows the bare time for a same-day timed entry', () => {
    expect(
      formatParisWhenCompact(
        new Date('2026-09-01T16:00:00Z'),
        new Date('2026-09-01T18:30:00Z'),
        false,
      ),
    ).toBe('18h00')
  })

  it('shows the bare start time for a same-day entry with no end at all', () => {
    expect(formatParisWhenCompact(new Date('2026-09-01T16:00:00Z'), null, false)).toBe('18h00')
  })

  it('shows nothing for a same-day all-day entry', () => {
    expect(
      formatParisWhenCompact(
        new Date('2026-09-01T16:00:00Z'),
        new Date('2026-09-01T20:00:00Z'),
        true,
      ),
    ).toBe('')
    expect(formatParisWhenCompact(new Date('2026-09-01T16:00:00Z'), null, true)).toBe('')
  })

  it('shows only the end date for a multi-day entry, timed or all-day alike', () => {
    // Same span as formatParisWhen's multi-day cases above: the cell this
    // renders in is placed once (its own start day, or the 1st of a later
    // month), so this is the only signal that the entry continues.
    expect(
      formatParisWhenCompact(
        new Date('2027-05-15T08:00:00Z'),
        new Date('2027-06-15T18:00:00Z'),
        false,
      ),
    ).toBe("jusqu'au 15 juin")
    expect(
      formatParisWhenCompact(
        new Date('2027-05-15T00:00:00Z'),
        new Date('2027-06-15T00:00:00Z'),
        true,
      ),
    ).toBe("jusqu'au 15 juin")
  })

  it('treats a midnight-crossing entry as multi-day, matching formatParisWhen', () => {
    expect(
      formatParisWhenCompact(
        new Date('2026-07-14T21:00:00Z'),
        new Date('2026-07-14T23:00:00Z'),
        false,
      ),
    ).toBe("jusqu'au 15 juillet")
  })
})
