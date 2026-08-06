import Link from 'next/link'
import type { AgendaEntry } from '@/lib/events'
import { buildMonthGrid } from '@/lib/month-grid'
import { monthLabel } from '@/lib/agenda-params'
import { formatParisTime, parisParts } from '@/lib/paris-time'

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']

/** 'YYYY-MM-DD' of an instant in Paris — the key buildMonthGrid produces. */
function parisDayKey(instant: Date): string {
  const { year, month, day } = parisParts(instant)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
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
  const byDay = new Map<string, AgendaEntry[]>()
  for (const entry of entries) {
    const key = parisDayKey(entry.startsAt)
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
                      {!entry.allDay && (
                        <span className="block text-secondaire">
                          {formatParisTime(entry.startsAt)}
                        </span>
                      )}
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
