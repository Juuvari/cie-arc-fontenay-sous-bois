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
 */
export function Agenda({
  entries,
  view,
  year,
  month,
  basePath,
}: {
  entries: AgendaEntry[]
  view: AgendaView
  year: number
  month: number
  basePath: string
}) {
  const previous = shiftMonth(year, month, -1)
  const next = shiftMonth(year, month, 1)
  const href = (params: { vue?: AgendaView; mois?: string }) =>
    `${basePath}?vue=${params.vue ?? view}&mois=${params.mois ?? monthParam(year, month)}`

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Link href={href({ mois: monthParam(previous.year, previous.month) })} className="label-caps text-foret">
          ← {monthLabel(previous.year, previous.month)}
        </Link>
        <Link href={href({ mois: monthParam(next.year, next.month) })} className="label-caps text-foret">
          {monthLabel(next.year, next.month)} →
        </Link>
        <Link
          href={href({ vue: view === 'grille' ? 'liste' : 'grille' })}
          className="label-caps ml-auto text-foret"
        >
          {view === 'grille' ? 'Voir en liste' : 'Voir en grille'}
        </Link>
      </div>

      {view === 'grille' ? (
        <MonthGrid entries={entries} year={year} month={month} />
      ) : (
        <EventList entries={entries} />
      )}
    </>
  )
}
