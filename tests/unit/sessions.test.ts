import { describe, expect, it } from 'vitest'
import {
  countSessions,
  formatSessionDate,
  generateSessions,
  parsePlaces,
  parseSlots,
  parseTarget,
  parseWeekdays,
  SLOT_LABELS,
} from '@/lib/sessions'

describe('generateSessions', () => {
  it('expands a single day into its chosen slots', () => {
    expect(generateSessions('2026-05-16', '2026-05-16', [6], ['matin', 'apres_midi'])).toEqual([
      { sessionDate: '2026-05-16', slot: 'matin' },
      { sessionDate: '2026-05-16', slot: 'apres_midi' },
    ])
  })

  it('crosses a month boundary without dropping or duplicating a day', () => {
    // Saturdays and Sundays, 30 May to 1 June 2026. 30 May is a Saturday,
    // 31 May a Sunday, 1 June a Monday and therefore excluded.
    expect(generateSessions('2026-05-30', '2026-06-01', [0, 6], ['matin'])).toEqual([
      { sessionDate: '2026-05-30', slot: 'matin' },
      { sessionDate: '2026-05-31', slot: 'matin' },
    ])
  })

  it('returns nothing when the chosen weekday never occurs in the range', () => {
    // 18-20 May 2026 are Monday to Wednesday; 0 is Sunday.
    expect(generateSessions('2026-05-18', '2026-05-20', [0], ['matin'])).toEqual([])
  })

  it('includes the end date — the range is inclusive', () => {
    expect(generateSessions('2026-05-16', '2026-05-17', [0, 6], ['matin'])).toEqual([
      { sessionDate: '2026-05-16', slot: 'matin' },
      { sessionDate: '2026-05-17', slot: 'matin' },
    ])
  })

  it('crosses the spring DST change without losing a day', () => {
    // France moves to summer time on 29 March 2026. A date-only generator
    // must not care, and this test is what proves it does not: an
    // implementation built on local-time Date arithmetic drops or repeats
    // 29 March here.
    expect(generateSessions('2026-03-28', '2026-03-30', [0, 1, 6], ['matin'])).toEqual([
      { sessionDate: '2026-03-28', slot: 'matin' },
      { sessionDate: '2026-03-29', slot: 'matin' },
      { sessionDate: '2026-03-30', slot: 'matin' },
    ])
  })

  it('returns nothing for an empty weekday selection', () => {
    expect(generateSessions('2026-05-16', '2026-05-20', [], ['matin'])).toEqual([])
  })

  it('returns nothing for an empty slot selection', () => {
    expect(generateSessions('2026-05-16', '2026-05-20', [6], [])).toEqual([])
  })

  it('returns nothing when the end date precedes the start', () => {
    // Not a throw: the admin form is where that becomes a message. A pure
    // function returning nothing for an empty range is the honest answer.
    expect(generateSessions('2026-05-20', '2026-05-16', [6], ['matin'])).toEqual([])
  })

  it('orders slots matin before apres_midi regardless of input order', () => {
    expect(generateSessions('2026-05-16', '2026-05-16', [6], ['apres_midi', 'matin'])).toEqual([
      { sessionDate: '2026-05-16', slot: 'matin' },
      { sessionDate: '2026-05-16', slot: 'apres_midi' },
    ])
  })

  it('rejects a day that overflows its month instead of rolling into the next one', () => {
    // Date.parse('2026-02-30T00:00:00Z') resolves to 2 March: JavaScript's
    // ISO parser checks the month range but not the day against that
    // month's real length. Without the round-trip check this would
    // silently generate a session on 2 March for a request that named 30
    // February — a wrong calendar entry for a real club. The whole range
    // is unparseable here, same as any other malformed 'to', so the honest
    // answer is nothing rather than a session on a date nobody asked for.
    expect(generateSessions('2026-02-28', '2026-02-30', [0, 1, 2, 3, 4, 5, 6], ['matin'])).toEqual(
      [],
    )
  })

  it('rejects a day that overflows a 30-day month', () => {
    // '2026-04-31' resolves to 1 May for the same reason.
    expect(generateSessions('2026-04-31', '2026-04-31', [0, 1, 2, 3, 4, 5, 6], ['matin'])).toEqual(
      [],
    )
  })

  it('still accepts a real leap day', () => {
    // The two tests above only prove overflowing days are rejected. Without
    // this, a future refactor of the round-trip check in utcMidnight could
    // break parsing for every 29 February and the whole suite would stay
    // green — generateSessions would return [] for the club's 2028
    // leap-day permanence and nothing here would catch it. 29 February 2028
    // is a Tuesday.
    expect(generateSessions('2028-02-29', '2028-02-29', [2], ['matin'])).toHaveLength(1)
  })
})

describe('countSessions', () => {
  it('agrees with generateSessions().length on an ordinary range', () => {
    expect(countSessions('2026-05-30', '2026-06-01', [0, 6], ['matin'])).toBe(
      generateSessions('2026-05-30', '2026-06-01', [0, 6], ['matin']).length,
    )
  })

  it('agrees with generateSessions().length across a month boundary with both slots', () => {
    expect(countSessions('2026-05-16', '2026-06-16', [1, 3, 5], ['matin', 'apres_midi'])).toBe(
      generateSessions('2026-05-16', '2026-06-16', [1, 3, 5], ['matin', 'apres_midi']).length,
    )
  })

  it('agrees with generateSessions().length across the spring DST change', () => {
    expect(countSessions('2026-03-28', '2026-03-30', [0, 1, 6], ['matin'])).toBe(
      generateSessions('2026-03-28', '2026-03-30', [0, 1, 6], ['matin']).length,
    )
  })

  it('is 0 for an empty weekday selection', () => {
    expect(countSessions('2026-05-16', '2026-05-20', [], ['matin'])).toBe(0)
  })

  it('is 0 for an empty slot selection', () => {
    expect(countSessions('2026-05-16', '2026-05-20', [6], [])).toBe(0)
  })

  it('is 0 when the end date precedes the start', () => {
    expect(countSessions('2026-05-20', '2026-05-16', [6], ['matin'])).toBe(0)
  })

  it('is 0 for an unparseable date (the day-overflow case)', () => {
    expect(countSessions('2026-02-28', '2026-02-30', [0, 1, 2, 3, 4, 5, 6], ['matin'])).toBe(0)
  })

  it('rejects a huge span by computing the count arithmetically, without building it', () => {
    // The finding this guards against: a hand-crafted from=1000-01-01,
    // to=9999-12-31, every weekday, both slots — generateSessions() would
    // build on the order of 6.5 million objects for this. countSessions()
    // must reach the same figure's ballpark without ever allocating an
    // array; if it silently fell back to generating and measuring, this
    // test would make the suite pay exactly the cost the fix exists to
    // avoid. Bounding by known figures instead of an exact number: roughly
    // 9000 years × 365.25 days × 2 slots is on the order of 6.5 million.
    const count = countSessions('1000-01-01', '9999-12-31', [0, 1, 2, 3, 4, 5, 6], [
      'matin',
      'apres_midi',
    ])
    expect(count).toBeGreaterThan(6_000_000)
    expect(count).toBeLessThan(7_000_000)
  })
})

describe('parseSlots', () => {
  it('keeps only recognised slots', () => {
    expect(parseSlots(['matin', 'soir', 'apres_midi'])).toEqual(['matin', 'apres_midi'])
  })

  it('drops duplicates', () => {
    expect(parseSlots(['matin', 'matin'])).toEqual(['matin'])
  })

  it('returns an empty array for nothing recognisable', () => {
    expect(parseSlots(['nuit'])).toEqual([])
  })
})

describe('parseWeekdays', () => {
  it('keeps only 0 to 6', () => {
    expect(parseWeekdays(['0', '6', '7', '-1', 'samedi'])).toEqual([0, 6])
  })

  it('drops duplicates', () => {
    expect(parseWeekdays(['6', '6'])).toEqual([6])
  })
})

describe('parseTarget', () => {
  it('defaults to 1 when the field is entirely absent from the form', () => {
    expect(parseTarget(null)).toBe(1)
  })

  it('defaults a cleared field to 1, not 0', () => {
    // A cleared <input type="number"> submits '', not null. Number('') is
    // 0, a valid non-negative integer, so a naive `Number(raw ?? 1)` would
    // silently write target = 0 instead of falling back — every generated
    // or edited half-day would then read "0/0" and never trigger the
    // member-facing "Il manque du monde" prompt.
    expect(parseTarget('')).toBe(1)
  })

  it('reads a genuine 0 as 0', () => {
    // Once the field actually holds '0' it must be trusted: a publisher
    // can legitimately mark a half-day as needing nobody.
    expect(parseTarget('0')).toBe(0)
  })

  it('parses an ordinary value', () => {
    expect(parseTarget('3')).toBe(3)
  })

  it('defaults a whitespace-only field to 1, not 0', () => {
    // Number(' ') is 0, same as Number(''): JavaScript's numeric coercion
    // treats any whitespace-only string as empty. An <input type="number">
    // cannot submit ' ', but a hand-crafted target=%20 request can, and
    // without trimming first it would land on the exact silent target = 0
    // this function exists to prevent.
    expect(parseTarget(' ')).toBe(1)
  })

  it('defaults a tab-only field to 1, not 0', () => {
    expect(parseTarget('\t')).toBe(1)
  })

  it('defaults a newline-only field to 1, not 0', () => {
    expect(parseTarget('\n')).toBe(1)
  })

  it('trims surrounding whitespace off an otherwise ordinary value', () => {
    expect(parseTarget(' 3 ')).toBe(3)
  })
})

describe('parsePlaces', () => {
  it('defaults to 0 when the field is entirely absent from the form', () => {
    expect(parsePlaces(null)).toBe(0)
  })

  it('defaults a cleared field to 0', () => {
    // Unlike parseTarget, a blank "Places" box means "no public places" —
    // defaulting it to 1 would open a session to the public by accident.
    expect(parsePlaces('')).toBe(0)
  })

  it('defaults a whitespace-only field to 0', () => {
    // Number(' ') is 0, so trimming first doesn't change the outcome here —
    // but it is what makes that 0 intentional rather than a coincidence of
    // JS numeric coercion, matching parseTarget's own reasoning.
    expect(parsePlaces(' ')).toBe(0)
  })

  it('reads a genuine 0 as 0', () => {
    expect(parsePlaces('0')).toBe(0)
  })

  it('parses an ordinary value', () => {
    expect(parsePlaces('12')).toBe(12)
  })
})

describe('formatSessionDate', () => {
  it('reads as French, with the weekday', () => {
    expect(formatSessionDate('2026-05-16')).toBe('samedi 16 mai 2026')
  })

  it('is unaffected by the DST boundary', () => {
    expect(formatSessionDate('2026-03-29')).toBe('dimanche 29 mars 2026')
  })
})

describe('SLOT_LABELS', () => {
  it("is the club's French wording", () => {
    expect(SLOT_LABELS.matin).toBe('Matin')
    expect(SLOT_LABELS.apres_midi).toBe('Après-midi')
  })
})
