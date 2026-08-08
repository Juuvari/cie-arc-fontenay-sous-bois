import { describe, expect, it } from 'vitest'
import {
  formatSessionDate,
  generateSessions,
  parseSlots,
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
