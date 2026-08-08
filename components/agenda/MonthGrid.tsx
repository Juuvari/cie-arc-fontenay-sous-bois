import Link from 'next/link'
import type { AgendaEntry } from '@/lib/events'
import { buildMonthGrid, placementKey } from '@/lib/month-grid'
import { monthBounds, monthLabel } from '@/lib/agenda-params'
import { formatParisWhenCompact } from '@/lib/paris-time'

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']

/** The cell's own day number already establishes the date, so this renders
 * only the compact time/span line — nothing at all for a same-day all-day
 * entry, which formatParisWhenCompact signals with "". */
function EntryLine({ entry }: { entry: AgendaEntry }) {
  const line = formatParisWhenCompact(entry.startsAt, entry.endsAt, entry.allDay)
  if (!line) return null
  return <span className="block text-secondaire">{line}</span>
}

export function MonthGrid({
  entries,
  year,
  month,
}: {
  entries: AgendaEntry[]
  year: number
  month: number
}) {
  // An event's start can be in an earlier month than the one being
  // displayed — the prix général, seeded 15 May to 15 June, must still show
  // up in June. placementKey owns that rule; see lib/month-grid.ts.
  const { from } = monthBounds(year, month)
  const byDay = new Map<string, AgendaEntry[]>()
  for (const entry of entries) {
    const key = placementKey(entry.startsAt, from)
    byDay.set(key, [...(byDay.get(key) ?? []), entry])
  }

  return (
    // A plain table: the month grid is tabular data, and marked up as one it
    // is announced correctly by a screen reader without a keyboard
    // navigation layer to build. The wrapper scrolls rather than letting the
    // page scroll sideways on a phone.
    <div className="overflow-x-auto">
      <table className="w-full table-fixed border-collapse text-sm">
        <caption className="label-caps mb-3 text-left text-foret">
          {monthLabel(year, month)}
        </caption>
        <thead>
          <tr>
            {WEEKDAYS.map((day) => (
              <th key={day} scope="col" className="border border-foret/15 p-2 text-secondaire">
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {buildMonthGrid(year, month).map((week) => (
            <tr key={week[0].key}>
              {week.map((cell) => (
                <td
                  key={cell.key}
                  className={`h-24 border border-foret/15 p-1 align-top ${
                    cell.inMonth ? '' : 'bg-parchemin-2 text-secondaire'
                  }`}
                >
                  <span className="block text-secondaire">{cell.day}</span>
                  {(byDay.get(cell.key) ?? []).map((entry) => (
                    <span key={entry.id} className="mt-1 block text-foret">
                      {entry.slug ? (
                        <Link href={`/agenda/${entry.slug}`} className="hover:text-laiton">
                          {entry.title}
                        </Link>
                      ) : (
                        entry.title
                      )}
                      <EntryLine entry={entry} />
                    </span>
                  ))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
