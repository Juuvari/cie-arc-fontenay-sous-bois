import { parisInstant, parisParts } from '@/lib/paris-time'
import { slugify, withSuffix } from '@/lib/slug'

/**
 * Suggest a slug carrying the event's year, so this season's "Concours en
 * salle" does not collide with next season's. The database's unique
 * constraint remains the real guarantee; this exists so the editor offers a
 * working slug instead of surfacing a constraint violation.
 *
 * The year comes from the Paris calendar, not UTC: an event at 00:30 on
 * 1 January is a January event to the club.
 */
export function suggestEventSlug(title: string, startsAt: Date, taken: string[]): string {
  const base = `${slugify(title)}-${parisParts(startsAt).year}`
  if (!taken.includes(base)) return base

  let n = 2
  while (taken.includes(withSuffix(base, n))) n += 1
  return withSuffix(base, n)
}

/**
 * A `<input type="date">` and `<input type="time">` pair, read as Paris wall
 * clock. An admin typing 09:00 means nine in the morning at the club — not
 * nine UTC, and not nine wherever the server happens to run.
 */
export function toParisInstant(dateValue: string, timeValue: string): Date {
  const [year, month, day] = dateValue.split('-').map(Number)
  const [hours, minutes] = timeValue ? timeValue.split(':').map(Number) : [0, 0]
  return parisInstant(year, month, day, hours, minutes)
}
