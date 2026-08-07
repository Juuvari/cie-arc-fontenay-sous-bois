import { describe, expect, it } from 'vitest'
import { expandSeries, type EventSeries } from '@/lib/recurrence'

// Tuesdays, 18h00–20h30, one season.
const TUESDAYS: EventSeries = {
  id: 'series-1',
  title: 'Entraînement adultes',
  categorySlug: 'entrainement',
  categoryLabel: 'Entraînement',
  place: 'Gymnase Joliot-Curie',
  weekday: 2,
  startsTime: '18:00',
  endsTime: '20:30',
  seasonStart: '2026-09-01',
  seasonEnd: '2027-06-30',
}

const iso = (o: { startsAt: Date }) => o.startsAt.toISOString()

describe('expandSeries', () => {
  it('produces one occurrence per matching weekday in the window', () => {
    const out = expandSeries(TUESDAYS, [], new Date('2026-09-01T00:00:00Z'), new Date('2026-09-30T23:59:59Z'))
    // September 2026: Tuesdays fall on the 1st, 8th, 15th, 22nd and 29th,
    // all at 18h00 Paris time (UTC+2 in September).
    expect(out.map(iso)).toEqual([
      '2026-09-01T16:00:00.000Z',
      '2026-09-08T16:00:00.000Z',
      '2026-09-15T16:00:00.000Z',
      '2026-09-22T16:00:00.000Z',
      '2026-09-29T16:00:00.000Z',
    ])
  })

  it('keeps 18h00 local across the October clock change', () => {
    // 25 October 2026 is the change; the Tuesdays either side are the 20th
    // (summer, UTC+2) and the 27th (winter, UTC+1). Naive week-adding keeps
    // the UTC hour and silently moves the local one.
    const out = expandSeries(TUESDAYS, [], new Date('2026-10-19T00:00:00Z'), new Date('2026-10-28T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2026-10-20T16:00:00.000Z', '2026-10-27T17:00:00.000Z'])
  })

  it('keeps 18h00 local across the March clock change', () => {
    // 28 March 2027 is the change; the Tuesdays either side are the 23rd
    // (winter) and the 30th (summer).
    const out = expandSeries(TUESDAYS, [], new Date('2027-03-22T00:00:00Z'), new Date('2027-03-31T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2027-03-23T17:00:00.000Z', '2027-03-30T16:00:00.000Z'])
  })

  it('carries the end time across a clock change too', () => {
    const out = expandSeries(TUESDAYS, [], new Date('2026-10-26T00:00:00Z'), new Date('2026-10-28T23:59:59Z'))
    expect(out[0].endsAt!.toISOString()).toBe('2026-10-27T19:30:00.000Z')
  })

  it('omits cancelled dates', () => {
    const out = expandSeries(TUESDAYS, ['2026-09-15'], new Date('2026-09-01T00:00:00Z'), new Date('2026-09-30T23:59:59Z'))
    expect(out).toHaveLength(4)
    expect(out.map(iso).some((s) => s.startsWith('2026-09-15'))).toBe(false)
  })

  it('honours a cancellation on the first day of the season', () => {
    const out = expandSeries(TUESDAYS, ['2026-09-01'], new Date('2026-09-01T00:00:00Z'), new Date('2026-09-08T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2026-09-08T16:00:00.000Z'])
  })

  it('includes an occurrence falling exactly on the season start', () => {
    // 1 September 2026 is a Tuesday, so the boundary is genuinely exercised.
    const out = expandSeries(TUESDAYS, [], new Date('2026-08-01T00:00:00Z'), new Date('2026-09-02T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2026-09-01T16:00:00.000Z'])
  })

  it('includes an occurrence falling exactly on the season end', () => {
    // 30 June 2027 is a Wednesday, so use a Wednesday series to hit the edge.
    const wednesdays = { ...TUESDAYS, weekday: 3 }
    const out = expandSeries(wednesdays, [], new Date('2027-06-29T00:00:00Z'), new Date('2027-07-31T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2027-06-30T16:00:00.000Z'])
  })

  it('clips to the requested window, not the season', () => {
    const out = expandSeries(TUESDAYS, [], new Date('2026-09-09T00:00:00Z'), new Date('2026-09-16T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2026-09-15T16:00:00.000Z'])
  })

  it('returns nothing for a window outside the season', () => {
    expect(expandSeries(TUESDAYS, [], new Date('2027-08-01T00:00:00Z'), new Date('2027-08-31T23:59:59Z'))).toEqual([])
  })

  it('returns nothing for a window containing no instance of the weekday', () => {
    // 2 to 7 September 2026 is Wednesday to Monday — no Tuesday.
    expect(expandSeries(TUESDAYS, [], new Date('2026-09-02T00:00:00Z'), new Date('2026-09-07T23:59:59Z'))).toEqual([])
  })

  it('leaves endsAt null when the series has no end time', () => {
    const open = { ...TUESDAYS, endsTime: null }
    const out = expandSeries(open, [], new Date('2026-09-01T00:00:00Z'), new Date('2026-09-02T23:59:59Z'))
    expect(out[0].endsAt).toBeNull()
  })
})
