import { Fragment } from 'react'
import Link from 'next/link'
import type { AgendaEntry } from '@/lib/events'
import { buildMonthGrid, placementKey } from '@/lib/month-grid'
import { monthBounds, monthLabel } from '@/lib/agenda-params'
import { formatParisWhen, formatParisWhenCompact } from '@/lib/paris-time'

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']

/** The cell's own day number already establishes the date, so this renders
 * only the compact time/span line — nothing at all for a same-day all-day
 * entry, which formatParisWhenCompact signals with "". */
function EntryLine({ entry }: { entry: AgendaEntry }) {
  const line = formatParisWhenCompact(entry.startsAt, entry.endsAt, entry.allDay)
  if (!line) return null
  return <span className="block text-secondaire">{line}</span>
}

/**
 * The open event's summary, as a full-width row splitting the calendar
 * between the week holding the event and the next one.
 *
 * A summary, not the whole description: it has to stay short enough that the
 * rest of the month is still on screen, which is the entire point of opening
 * it here rather than navigating away.
 */
function Band({ entry, closeHref }: { entry: AgendaEntry; closeHref: string }) {
  return (
    <tr>
      <td
        colSpan={7}
        id={`evenement-${entry.slug}`}
        // The fragment target must itself be focusable for the toggle
        // link's `#evenement-<slug>` anchor to actually move focus here
        // (and let a screen reader announce the band on arrival) rather
        // than only scrolling it into view. -1 keeps it out of the Tab
        // sequence — it's a landing spot, not a stop along the way.
        tabIndex={-1}
        className="border border-foret/15 bg-parchemin-2 p-5 align-top"
      >
        <div className="flex items-start gap-4">
          <div className="min-w-0">
            <span className="label-caps block text-secondaire">{entry.categoryLabel}</span>
            <h3 className="mt-1 text-lg text-foret">{entry.title}</h3>
            <p className="mt-1 text-secondaire">
              {formatParisWhen(entry.startsAt, entry.endsAt, entry.allDay)}
              {entry.place ? ` — ${entry.place}` : ''}
            </p>
            {entry.excerpt && <p className="mt-2 text-corps">{entry.excerpt}</p>}
            {/* hover:text-sauge, not laiton: this cell sits on
                --parchemin-2, where laiton measures 2.95:1 (below even the
                3:1 large-text floor). sauge reaches 4.99:1 here — see
                tests/unit/contrast.test.ts. */}
            <Link
              href={`/agenda/${entry.slug}`}
              className="label-caps mt-3 inline-block text-foret hover:text-sauge"
            >
              Voir la page complète
            </Link>
          </div>
          <Link href={closeHref} className="label-caps ml-auto shrink-0 text-foret hover:text-sauge">
            Fermer
          </Link>
        </div>
      </td>
    </tr>
  )
}

export function MonthGrid({
  entries,
  year,
  month,
  open,
  toggleHref,
}: {
  entries: AgendaEntry[]
  year: number
  month: number
  open: string | null
  toggleHref: (slug: string) => string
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

  // An `ouvert` naming something not in this month is not an error — a stale
  // link, a month change, or an event this caller may not see all land here
  // and simply open nothing.
  const openEntry = open ? (entries.find((entry) => entry.slug === open) ?? null) : null
  // The band splits at the week where the grid *placed* the event, which for
  // a multi-month event is not the week of its real start date.
  const openKey = openEntry ? placementKey(openEntry.startsAt, from) : null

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
          {/* A week is two sibling rows when its band is open, so each week
              needs a keyed Fragment — the key moves off the <tr> and onto
              it. A keyless fragment inside a .map is a React warning. */}
          {buildMonthGrid(year, month).map((week) => (
            <Fragment key={week[0].key}>
              <tr>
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
                        {/* An occurrence has no slug: a single training
                            session has no row, no description and no page,
                            so it is plain text with nothing to open. */}
                        {entry.slug ? (
                          <Link
                            href={toggleHref(entry.slug)}
                            className="block truncate hover:text-laiton"
                          >
                            {entry.title}
                          </Link>
                        ) : (
                          <span className="block truncate">{entry.title}</span>
                        )}
                        <EntryLine entry={entry} />
                      </span>
                    ))}
                  </td>
                ))}
              </tr>
              {openEntry && openKey && week.some((cell) => cell.key === openKey) && (
                <Band entry={openEntry} closeHref={toggleHref(openEntry.slug!)} />
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
