import { describe, expect, it } from 'vitest'
import { buildMonthGrid } from '@/lib/month-grid'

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
