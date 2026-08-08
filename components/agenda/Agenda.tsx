import Link from 'next/link'
import type { AgendaEntry } from '@/lib/events'
import { monthLabel, monthParam, shiftMonth, type AgendaView } from '@/lib/agenda-params'
import { EventList } from './EventList'
import { MonthGrid } from './MonthGrid'

/**
 * Both agenda routes render this. It receives entries already narrowed and
 * sorted by lib/events.ts and performs no filtering of its own — a component
 * that decided what to show would be a second, weaker copy of a rule that
 * belongs in the database.
 *
 * `basePath` is what makes one component serve two routes: every link it
 * builds is relative to the page it is on, so the members' agenda never
 * sends a member to the public one and loses half the calendar.
 *
 * Every URL on the calendar is built here, including the band's. MonthGrid
 * receives a link builder rather than assembling its own: a toggle link that
 * forgot `mois` would silently move the visitor to the current month, and one
 * that forgot `basePath` would throw a member out to the public calendar.
 */
export function Agenda({
  entries,
  view,
  year,
  month,
  basePath,
  open,
}: {
  entries: AgendaEntry[]
  view: AgendaView
  year: number
  month: number
  basePath: string
  /** Slug of the event whose band is open, or null. Grid view only. */
  open: string | null
}) {
  const previous = shiftMonth(year, month, -1)
  const next = shiftMonth(year, month, 1)

  // `ouvert: undefined` keeps whatever is currently open; `ouvert: null`
  // drops it deliberately. The month and view links use null: an event that
  // is open in September is not open in October, and the list view has no
  // band at all.
  const href = (params: { vue?: AgendaView; mois?: string; ouvert?: string | null }) => {
    const vue = params.vue ?? view
    const mois = params.mois ?? monthParam(year, month)
    const ouvert = params.ouvert === undefined ? open : params.ouvert
    const base = `${basePath}?vue=${vue}&mois=${mois}`
    return ouvert ? `${base}&ouvert=${ouvert}` : base
  }

  /** Opens the given event's band, or closes it if it is the open one. */
  const toggleHref = (slug: string) =>
    slug === open ? href({ ouvert: null }) : `${href({ ouvert: slug })}#evenement-${slug}`

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Link
          href={href({ mois: monthParam(previous.year, previous.month), ouvert: null })}
          className="label-caps text-foret"
        >
          ← {monthLabel(previous.year, previous.month)}
        </Link>
        <Link
          href={href({ mois: monthParam(next.year, next.month), ouvert: null })}
          className="label-caps text-foret"
        >
          {monthLabel(next.year, next.month)} →
        </Link>
        <Link
          href={href({ vue: view === 'grille' ? 'liste' : 'grille', ouvert: null })}
          className="label-caps ml-auto text-foret"
        >
          {view === 'grille' ? 'Voir en liste' : 'Voir en grille'}
        </Link>
      </div>

      {view === 'grille' ? (
        <MonthGrid
          entries={entries}
          year={year}
          month={month}
          open={open}
          toggleHref={toggleHref}
        />
      ) : (
        <EventList entries={entries} />
      )}
    </>
  )
}
