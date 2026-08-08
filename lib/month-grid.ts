import { parisParts } from '@/lib/paris-time'

export type GridDay = {
  /** 'YYYY-MM-DD' in Paris civil terms — also the React key. */
  key: string
  day: number
  inMonth: boolean
}

/**
 * The month as weeks of seven days, Monday first, padded with the
 * neighbouring months' days so every week is full.
 *
 * All arithmetic is in UTC: these are civil dates with no time attached, so
 * daylight saving cannot apply, and doing it in local time would make the
 * grid depend on the server's timezone.
 */
export function buildMonthGrid(year: number, month: number): GridDay[][] {
  const first = new Date(Date.UTC(year, month - 1, 1))
  const isoWeekday = first.getUTCDay() === 0 ? 7 : first.getUTCDay()

  const cursor = new Date(Date.UTC(year, month - 1, 1 - (isoWeekday - 1)))
  const weeks: GridDay[][] = []

  do {
    const week: GridDay[] = []
    for (let i = 0; i < 7; i += 1) {
      week.push({
        key: cursor.toISOString().slice(0, 10),
        day: cursor.getUTCDate(),
        inMonth: cursor.getUTCMonth() === month - 1 && cursor.getUTCFullYear() === year,
      })
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
    weeks.push(week)
  } while (cursor.getUTCMonth() === month - 1 && cursor.getUTCFullYear() === year)

  return weeks
}

/**
 * Which cell of the given month's grid an entry occupies: its own start
 * day, or the month's first day when it started earlier.
 *
 * The single home for this rule. It used to live inline in MonthGrid while
 * the band that opens beneath a cell had to derive it again — two copies of
 * one rule is exactly how a multi-month event ends up drawn in one place
 * and expanded in another. Both callers use this.
 *
 * `monthFrom` is monthBounds(year, month).from. The returned string matches
 * GridDay.key, so a caller can compare it directly against a cell.
 */
export function placementKey(startsAt: Date, monthFrom: Date): string {
  const placed = startsAt < monthFrom ? monthFrom : startsAt
  const { year, month, day } = parisParts(placed)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
