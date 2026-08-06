import Link from 'next/link'
import type { AgendaEntry } from '@/lib/events'
import { formatParisDate, formatParisTime } from '@/lib/paris-time'

function EntryTime({ entry }: { entry: AgendaEntry }) {
  if (entry.allDay) return null
  return (
    <span className="text-sm text-secondaire">
      {formatParisTime(entry.startsAt)}
      {entry.endsAt ? ` – ${formatParisTime(entry.endsAt)}` : ''}
    </span>
  )
}

function EntryBody({ entry }: { entry: AgendaEntry }) {
  return (
    <>
      <span className="label-caps block text-secondaire">{entry.categoryLabel}</span>
      <span className="mt-1 block text-foret">{entry.title}</span>
      <span className="mt-1 block text-sm text-secondaire">
        {formatParisDate(entry.startsAt)} <EntryTime entry={entry} />
        {entry.place ? ` — ${entry.place}` : ''}
      </span>
    </>
  )
}

export function EventList({ entries }: { entries: AgendaEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-secondaire">Aucun événement ce mois-ci.</p>
  }

  return (
    <ul className="flex flex-col gap-4">
      {entries.map((entry) => (
        <li key={entry.id} className="rounded-sm border border-foret/20 p-5">
          {/* An occurrence has no slug: a single training session is not a
              linkable thing, and rendering one as a link would 404. */}
          {entry.slug ? (
            <Link href={`/agenda/${entry.slug}`} className="block hover:text-laiton">
              <EntryBody entry={entry} />
            </Link>
          ) : (
            <EntryBody entry={entry} />
          )}
        </li>
      ))}
    </ul>
  )
}
