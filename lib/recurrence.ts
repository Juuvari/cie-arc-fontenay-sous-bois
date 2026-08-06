import { parisInstant } from '@/lib/paris-time'

/**
 * A recurring rule, as the calendar needs it.
 *
 * Note what is absent: `visibility`. This type is the contract that keeps
 * expansion out of the access-control story — RLS decides which series rows
 * the caller receives, and this function only decides how a row the caller
 * may already see is drawn on a grid. A visibility field here would make it
 * possible to write a filter that looks like security and is not.
 */
export type EventSeries = {
  id: string
  title: string
  categorySlug: string
  categoryLabel: string
  place: string
  /** ISO-8601: 1 = lundi … 7 = dimanche. */
  weekday: number
  /** 'HH:MM' or 'HH:MM:SS' as Postgres returns a `time`. */
  startsTime: string
  endsTime: string | null
  /** 'YYYY-MM-DD' */
  seasonStart: string
  seasonEnd: string
}

export type Occurrence = {
  seriesId: string
  title: string
  categorySlug: string
  categoryLabel: string
  place: string
  startsAt: Date
  endsAt: Date | null
}

type CivilDate = { year: number; month: number; day: number }

function parseDate(value: string): CivilDate {
  const [year, month, day] = value.split('-').map(Number)
  return { year, month, day }
}

function parseTime(value: string): { hours: number; minutes: number } {
  const [hours, minutes] = value.split(':').map(Number)
  return { hours, minutes }
}

function toKey({ year, month, day }: CivilDate): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * Civil-date arithmetic done in UTC on purpose.
 *
 * UTC has no daylight saving, so stepping a day here can never gain or lose
 * an hour. The wall-clock time is attached afterwards, per date, by
 * parisInstant. Stepping the *instant* instead — adding 7 × 24h to a
 * timestamp — is the bug this whole module exists to avoid: it drifts by an
 * hour at each clock change, in the direction where the calendar still looks
 * plausible and every time on it is wrong.
 */
function addDays(date: CivilDate, days: number): CivilDate {
  const stepped = new Date(Date.UTC(date.year, date.month - 1, date.day + days))
  return {
    year: stepped.getUTCFullYear(),
    month: stepped.getUTCMonth() + 1,
    day: stepped.getUTCDate(),
  }
}

/** ISO weekday (1 = Monday) of a civil date. */
function isoWeekday(date: CivilDate): number {
  const day = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()
  return day === 0 ? 7 : day
}

function compare(a: CivilDate, b: CivilDate): number {
  return (
    Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day)
  )
}

/**
 * Expand a rule into dated occurrences whose start falls in the half-open
 * range [from, to) — `from` inclusive, `to` exclusive. This filters on
 * `startsAt` only: an occurrence already in progress at `from` (for example
 * a session running 18h00–20h30 with `from` at 19h00) is not returned.
 *
 * Season boundaries are inclusive at both ends. Pure: same arguments, same
 * result, no clock read, no database.
 */
export function expandSeries(
  series: EventSeries,
  cancelledOn: readonly string[],
  from: Date,
  to: Date,
): Occurrence[] {
  const seasonStart = parseDate(series.seasonStart)
  const seasonEnd = parseDate(series.seasonEnd)
  const starts = parseTime(series.startsTime)
  const ends = series.endsTime ? parseTime(series.endsTime) : null
  const cancelled = new Set(cancelledOn)

  // Walk from the first matching weekday on or after the season start.
  let cursor = seasonStart
  const offset = (series.weekday - isoWeekday(cursor) + 7) % 7
  if (offset > 0) cursor = addDays(cursor, offset)

  const occurrences: Occurrence[] = []

  while (compare(cursor, seasonEnd) <= 0) {
    if (!cancelled.has(toKey(cursor))) {
      const startsAt = parisInstant(cursor.year, cursor.month, cursor.day, starts.hours, starts.minutes)

      // Half-open [from, to), matching the `.gte(...).lt(...)` the events
      // query uses. Closed at both ends here and half-open there would
      // double-count anything starting at exactly midnight on the first of
      // the following month, in the grid view only.
      if (startsAt >= from && startsAt < to) {
        occurrences.push({
          seriesId: series.id,
          title: series.title,
          categorySlug: series.categorySlug,
          categoryLabel: series.categoryLabel,
          place: series.place,
          startsAt,
          endsAt: ends
            ? parisInstant(cursor.year, cursor.month, cursor.day, ends.hours, ends.minutes)
            : null,
        })
      }
    }
    cursor = addDays(cursor, 7)
  }

  return occurrences
}
