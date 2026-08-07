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

/** Strips a trailing " <year>" from a formatParisDate() string, so a range
 * spanning one calendar year can drop its redundant first year: "du samedi
 * 15 mai au mardi 15 juin 2027" rather than repeating "2027" twice. */
function withoutTrailingYear(dateLabel: string, year: number): string {
  const suffix = ` ${year}`
  return dateLabel.endsWith(suffix) ? dateLabel.slice(0, -suffix.length) : dateLabel
}

/**
 * The one date/time line every agenda surface renders for an event, so the
 * five shapes below (and, critically, whether an end *date* ever appears)
 * are decided in one place instead of four.
 *
 * "Same day" and "different days" compare Paris **civil dates** via
 * parisParts, not the raw instants — an event from 23h00 to 01h00 crosses
 * midnight in Paris and must read as a range even though it's under two
 * hours long.
 *
 * - same Paris day, timed: "mardi 1er septembre 2026 — 18h00 à 20h30"
 * - same Paris day, timed, no end time: "mardi 1er septembre 2026 — 18h00"
 * - same Paris day, all-day: "mardi 1er septembre 2026"
 * - different Paris days, timed: "du samedi 15 mai 2027 à 10h00 au mardi 15
 *   juin 2027 à 20h00"
 * - different Paris days, all-day: "du samedi 15 mai au mardi 15 juin 2027"
 */
export function formatParisWhen(startsAt: Date, endsAt: Date | null, allDay: boolean): string {
  const startDate = formatParisDate(startsAt)

  if (!endsAt) {
    if (allDay) return startDate
    return `${startDate} — ${formatParisTime(startsAt)}`
  }

  const start = parisParts(startsAt)
  const end = parisParts(endsAt)
  const sameDay = start.year === end.year && start.month === end.month && start.day === end.day

  if (sameDay) {
    if (allDay) return startDate
    return `${startDate} — ${formatParisTime(startsAt)} à ${formatParisTime(endsAt)}`
  }

  const endDate = formatParisDate(endsAt)
  if (allDay) {
    const trimmedStart = start.year === end.year ? withoutTrailingYear(startDate, start.year) : startDate
    return `du ${trimmedStart} au ${endDate}`
  }

  return `du ${startDate} à ${formatParisTime(startsAt)} au ${endDate} à ${formatParisTime(endsAt)}`
}

/**
 * The compact variant for a month grid cell, where the day is already
 * established by the cell itself — repeating "mardi 1er septembre 2026"
 * inside the cell would be pure noise, and on a phone-width column it
 * breaks the layout. Two shapes only:
 *
 * - a same-Paris-day entry (or one with no end at all): the bare time —
 *   "18h00" — or "" for an all-day entry, so nothing renders below the
 *   title at all.
 * - a multi-day entry: "jusqu'au 15 juin", naming only the end date, since
 *   the grid places a multi-day entry on a single cell (its own start day,
 *   or the 1st of a later month it merely runs through — see MonthGrid) and
 *   this is what tells a reader it continues past that cell.
 *
 * Same Paris-civil-date comparison as formatParisWhen, for the same reason:
 * an entry crossing midnight in Paris must read as spanning two days.
 */
export function formatParisWhenCompact(startsAt: Date, endsAt: Date | null, allDay: boolean): string {
  if (!endsAt) return allDay ? '' : formatParisTime(startsAt)

  const start = parisParts(startsAt)
  const end = parisParts(endsAt)
  const sameDay = start.year === end.year && start.month === end.month && start.day === end.day

  if (sameDay) return allDay ? '' : formatParisTime(startsAt)

  return `jusqu'au ${formatParisDayMonth(endsAt)}`
}
