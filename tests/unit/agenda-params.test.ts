import { describe, expect, it } from 'vitest'
import {
  monthBounds,
  monthLabel,
  monthParam,
  parseMonth,
  parseOpen,
  parseView,
  shiftMonth,
} from '@/lib/agenda-params'

const NOW = new Date('2026-09-15T12:00:00Z')

describe('parseView', () => {
  it('reads the grid', () => expect(parseView('grille')).toBe('grille'))
  it('reads the list', () => expect(parseView('liste')).toBe('liste'))
  it('defaults to the list when absent', () => expect(parseView(undefined)).toBe('liste'))
  it('defaults to the list when unrecognised', () => expect(parseView('mosaique')).toBe('liste'))
  it('defaults to the list when repeated in the query string', () =>
    expect(parseView(['grille', 'liste'])).toBe('liste'))
})

describe('parseMonth', () => {
  it('reads a valid month', () => expect(parseMonth('2026-11', NOW)).toEqual({ year: 2026, month: 11 }))
  it('falls back to the current Paris month when absent', () =>
    expect(parseMonth(undefined, NOW)).toEqual({ year: 2026, month: 9 }))

  // A URL parameter is user input. A calendar that 500s on a typo is worse
  // than one that shows today.
  it.each([
    '',
    'septembre',
    '2026-13',
    '2026-00',
    '2026-1',
    '20261-01',
    '2026-01-05',
    '-1',
    '0050-03',
    '2101-01',
  ])('falls back to the current month for %o', (raw) =>
    expect(parseMonth(raw, NOW)).toEqual({ year: 2026, month: 9 }),
  )

  it('uses the Paris month, not the UTC one, at a boundary', () => {
    // 23:30 UTC on 30 September is 01:30 on 1 October in Paris.
    expect(parseMonth(undefined, new Date('2026-09-30T23:30:00Z'))).toEqual({ year: 2026, month: 10 })
  })
})

describe('monthParam and shiftMonth', () => {
  it('formats a month', () => expect(monthParam(2026, 9)).toBe('2026-09'))
  it('steps forward across a year', () => expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 }))
  it('steps back across a year', () => expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 }))
  it('round-trips through parseMonth', () =>
    expect(parseMonth(monthParam(2027, 3), NOW)).toEqual({ year: 2027, month: 3 }))
})

describe('monthBounds', () => {
  it('spans the whole month in Paris time', () => {
    const { from, to } = monthBounds(2026, 9)
    expect(from.toISOString()).toBe('2026-08-31T22:00:00.000Z') // 1 Sept 00:00 CEST
    expect(to.toISOString()).toBe('2026-09-30T22:00:00.000Z') // 1 Oct 00:00 CEST
  })

  it('is correct for a month containing a clock change', () => {
    const { from, to } = monthBounds(2026, 10)
    expect(from.toISOString()).toBe('2026-09-30T22:00:00.000Z') // CEST
    expect(to.toISOString()).toBe('2026-10-31T23:00:00.000Z') // CET
  })
})

describe('monthLabel', () => {
  it('names the month in French', () => expect(monthLabel(2026, 9)).toBe('septembre 2026'))
})

describe('parseOpen', () => {
  it('accepts a slug', () => {
    expect(parseOpen('prix-general-2027')).toBe('prix-general-2027')
  })

  it('accepts a slug with digits in every segment', () => {
    expect(parseOpen('concours-3d-2027')).toBe('concours-3d-2027')
  })

  it('rejects a repeated parameter, which Next gives as an array', () => {
    expect(parseOpen(['a', 'b'])).toBeNull()
  })

  it('rejects a missing parameter', () => {
    expect(parseOpen(undefined)).toBeNull()
  })

  it('rejects an empty string', () => {
    expect(parseOpen('')).toBeNull()
  })

  it('rejects uppercase, spaces, accents and punctuation', () => {
    for (const raw of ['Prix-General', 'prix general', 'prix-général', 'prix_general', '../etc']) {
      expect(parseOpen(raw), `"${raw}" must be rejected`).toBeNull()
    }
  })

  it('rejects leading, trailing and doubled hyphens', () => {
    for (const raw of ['-prix', 'prix-', 'prix--general']) {
      expect(parseOpen(raw), `"${raw}" must be rejected`).toBeNull()
    }
  })

  it('rejects an absurdly long value', () => {
    expect(parseOpen('a'.repeat(300))).toBeNull()
  })
})
