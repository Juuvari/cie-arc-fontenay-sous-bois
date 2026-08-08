import { parisInstant, parisParts } from '@/lib/paris-time'

export type AgendaView = 'liste' | 'grille'

/** Next gives a repeated query parameter as an array; treat that as invalid. */
type RawParam = string | string[] | undefined

export function parseView(raw: RawParam): AgendaView {
  return raw === 'grille' ? 'grille' : 'liste'
}

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/

/**
 * A URL parameter is user input, so anything unparseable falls back to the
 * current month rather than throwing. A calendar that 500s on a typo is
 * worse than one that shows today.
 */
export function parseMonth(raw: RawParam, now: Date): { year: number; month: number } {
  if (typeof raw === 'string') {
    const match = MONTH_PATTERN.exec(raw)
    if (match) {
      const year = Number(match[1])
      const month = Number(match[2])
      // A plausibility bound, not a product constraint: outside it,
      // Date.UTC's two-digit-year folding (year 50 -> 1950) sends
      // monthBounds and buildMonthGrid to a year nobody meant, rendering a
      // grid of a single all-blank week instead of falling back sanely.
      if (month >= 1 && month <= 12 && year >= 1970 && year <= 2100) return { year, month }
    }
  }
  const here = parisParts(now)
  return { year: here.year, month: here.month }
}

export function monthParam(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`
}

export function shiftMonth(year: number, month: number, delta: number) {
  const zeroBased = month - 1 + delta
  return {
    year: year + Math.floor(zeroBased / 12),
    month: ((zeroBased % 12) + 12) % 12 + 1,
  }
}

/**
 * The half-open instant range covering a Paris month: midnight on the first
 * to midnight on the first of the next month. Built with parisInstant so a
 * month containing a clock change gets the right length.
 */
export function monthBounds(year: number, month: number): { from: Date; to: Date } {
  const next = shiftMonth(year, month, 1)
  return {
    from: parisInstant(year, month, 1, 0, 0),
    to: parisInstant(next.year, next.month, 1, 0, 0),
  }
}

const MONTH_LABEL = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  month: 'long',
  year: 'numeric',
})

export function monthLabel(year: number, month: number): string {
  return MONTH_LABEL.format(parisInstant(year, month, 15, 12, 0))
}

// Matches what lib/slug.ts produces: lowercase alphanumeric segments joined
// by single hyphens.
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * The slug of the event whose band is open, or null.
 *
 * Shape validation only. The real gate is downstream: the band renders only
 * for a slug found among the entries the database returned for this month,
 * so a well-formed slug naming an event the caller may not see opens
 * nothing. This just keeps junk out of the links the page builds.
 */
export function parseOpen(raw: RawParam): string | null {
  if (typeof raw !== 'string') return null
  if (raw.length === 0 || raw.length > 200) return null
  return SLUG_PATTERN.test(raw) ? raw : null
}
