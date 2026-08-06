/**
 * Everything this project knows about wall-clock time.
 *
 * The club's calendar is always in Europe/Paris — never the viewer's locale.
 * A member checking the agenda from holiday abroad must see the club's time,
 * not their own, and a training session at 18h00 must stay at 18h00 across
 * the March and October clock changes.
 *
 * No date library: the project has none, and Intl does this correctly.
 */

const ZONE = 'Europe/Paris'

const PARTS_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  hour12: false,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
})

const ISO_WEEKDAY: Record<string, number> = {
  Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7,
}

function rawParts(instant: Date) {
  const parts = Object.fromEntries(
    PARTS_FORMAT.formatToParts(instant).map((p) => [p.type, p.value]),
  )
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    // `% 24` because some ICU builds render midnight as hour "24" under
    // hour12: false, which would put every midnight on the wrong day.
    hours: Number(parts.hour) % 24,
    minutes: Number(parts.minute),
    seconds: Number(parts.second),
    weekday: ISO_WEEKDAY[parts.weekday as string],
  }
}

/** Paris's offset from UTC, in milliseconds, at a given instant. */
export function parisOffsetMs(instant: Date): number {
  const p = rawParts(instant)
  const asIfUTC = Date.UTC(p.year, p.month - 1, p.day, p.hours, p.minutes, p.seconds)
  return asIfUTC - instant.getTime()
}

export function parisParts(instant: Date) {
  const { year, month, day, hours, minutes, weekday } = rawParts(instant)
  return { year, month, day, hours, minutes, weekday }
}

/**
 * The instant at which the Paris wall clock reads the given civil time.
 *
 * Two passes: guess by treating the civil time as UTC, read the offset that
 * actually applies at that guess, correct, then re-read. The second read
 * matters only within an hour of a transition, which is exactly where a
 * single pass lands on the wrong side.
 */
export function parisInstant(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
): Date {
  const asIfUTC = Date.UTC(year, month - 1, day, hours, minutes)
  const firstOffset = parisOffsetMs(new Date(asIfUTC))
  const firstGuess = asIfUTC - firstOffset
  const secondOffset = parisOffsetMs(new Date(firstGuess))
  return new Date(secondOffset === firstOffset ? firstGuess : asIfUTC - secondOffset)
}

const TIME_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  timeZone: ZONE,
  hour: '2-digit',
  minute: '2-digit',
})

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  timeZone: ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

const DAY_MONTH_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  timeZone: ZONE,
  day: 'numeric',
  month: 'long',
})

/** "18h00" — how the club writes times. */
export function formatParisTime(instant: Date): string {
  return TIME_FORMAT.format(instant).replace(':', 'h')
}

/**
 * French ordinal for the day of the month: "1er" on the first, otherwise
 * the bare number. Applied by editing the formatter's own `day` part rather
 * than string-replacing the finished output, so it can't also corrupt a
 * "31" or a year containing a "1".
 */
function withOrdinalDay(format: Intl.DateTimeFormat, instant: Date): string {
  return format
    .formatToParts(instant)
    .map((part) => (part.type === 'day' && part.value === '1' ? '1er' : part.value))
    .join('')
}

/** "mercredi 15 juillet 2026" / "mardi 1er septembre 2026" */
export function formatParisDate(instant: Date): string {
  return withOrdinalDay(DATE_FORMAT, instant)
}

/** "15 juillet" / "1er septembre" */
export function formatParisDayMonth(instant: Date): string {
  return withOrdinalDay(DAY_MONTH_FORMAT, instant)
}
