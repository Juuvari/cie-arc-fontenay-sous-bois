import { describe, expect, it } from 'vitest'
import { buildMonthGrid, placementKey } from '@/lib/month-grid'
import { monthBounds } from '@/lib/agenda-params'

describe('buildMonthGrid', () => {
  it('starts every week on Monday', () => {
    // 1 September 2026 is a Tuesday, so the first cell is Monday 31 August.
    const grid = buildMonthGrid(2026, 9)
    expect(grid[0][0]).toEqual({ key: '2026-08-31', day: 31, inMonth: false })
    expect(grid[0][1]).toEqual({ key: '2026-09-01', day: 1, inMonth: true })
  })

  it('gives every week exactly seven days', () => {
    for (const week of buildMonthGrid(2026, 9)) expect(week).toHaveLength(7)
  })

  it('covers the whole month', () => {
    const days = buildMonthGrid(2026, 9).flat().filter((d) => d.inMonth)
    expect(days).toHaveLength(30)
    expect(days[0].day).toBe(1)
    expect(days[29].day).toBe(30)
  })

  it('handles a month starting on a Monday without a leading blank week', () => {
    // 1 June 2026 is a Monday.
    const grid = buildMonthGrid(2026, 6)
    expect(grid[0][0]).toEqual({ key: '2026-06-01', day: 1, inMonth: true })
  })

  it('handles February in a leap year', () => {
    const days = buildMonthGrid(2028, 2).flat().filter((d) => d.inMonth)
    expect(days).toHaveLength(29)
  })

  it('produces unique keys', () => {
    const keys = buildMonthGrid(2026, 9).flat().map((d) => d.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('placementKey', () => {
  it('places an event on its own start day when it starts inside the month', () => {
    const { from } = monthBounds(2027, 5)
    expect(placementKey(new Date('2027-05-15T08:00:00Z'), from)).toBe('2027-05-15')
  })

  // The F1 case. The club's prix general runs 15 May to 15 June. Viewed
  // from June it must land on 1 June, not vanish and not be dropped back
  // into May — an event placed by its true start date disappears from every
  // month after the one it begins in.
  it('places an event that began in an earlier month on this months first day', () => {
    const { from } = monthBounds(2027, 6)
    expect(placementKey(new Date('2027-05-15T08:00:00Z'), from)).toBe('2027-06-01')
  })

  it('places an event starting exactly at the month boundary on that day', () => {
    const { from } = monthBounds(2027, 6)
    expect(placementKey(from, from)).toBe('2027-06-01')
  })

  it('returns a key that exists in the months grid', () => {
    const { from } = monthBounds(2027, 6)
    const keys = new Set(buildMonthGrid(2027, 6).flat().map((cell) => cell.key))
    expect(keys.has(placementKey(new Date('2027-05-15T08:00:00Z'), from))).toBe(true)
    expect(keys.has(placementKey(new Date('2027-06-20T18:30:00Z'), from))).toBe(true)
  })

  // Paris is UTC+2 in July: 22:30 UTC on the 14th is 00:30 on the 15th in
  // Paris, and the event belongs in the 15ths cell. Formatting the instant
  // in UTC would put it a day early.
  it('uses Paris civil dates, not UTC ones', () => {
    const { from } = monthBounds(2027, 7)
    expect(placementKey(new Date('2027-07-14T22:30:00Z'), from)).toBe('2027-07-15')
  })
})
