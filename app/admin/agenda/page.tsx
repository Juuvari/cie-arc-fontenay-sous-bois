import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { formatParisDate, parisInstant } from '@/lib/paris-time'

export const metadata = { title: 'Agenda' }

const VISIBILITY_LABELS: Record<string, string> = {
  brouillon: 'Brouillon',
  membres: 'Réservé aux membres',
  public: 'Public',
}

const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Lundi',
  2: 'Mardi',
  3: 'Mercredi',
  4: 'Jeudi',
  5: 'Vendredi',
  6: 'Samedi',
  7: 'Dimanche',
}

/** Postgres returns `time` as 'HH:MM:SS' and the club writes it "18h00". */
function formatTimeString(time: string): string {
  return time.slice(0, 5).replace(':', 'h')
}

/** 'YYYY-MM-DD' → "mardi 1er septembre 2027", reusing the same formatter the
 * events list already uses for `starts_at`. */
function formatSeasonDate(dateString: string): string {
  const [year, month, day] = dateString.split('-').map(Number)
  return formatParisDate(parisInstant(year, month, day, 0, 0))
}

export default async function AdminAgendaPage() {
  const supabase = await createServerClient()

  const [
    { data: events, error: eventsError },
    { data: series, error: seriesError },
    { data: categories },
  ] = await Promise.all([
    supabase
      .from('events')
      .select('id, title, starts_at, category_slug, visibility')
      .order('starts_at', { ascending: false }),
    supabase
      .from('event_series')
      .select('id, title, weekday, starts_time, ends_time, season_start, season_end, category_slug, visibility')
      .order('weekday'),
    supabase.from('event_categories').select('slug, label'),
  ])

  // PostgREST returns `data === null` on a failed read, same as an empty
  // one — without this, a database outage renders "Aucun événement pour le
  // moment." to a publisher, indistinguishable from an actually-empty
  // calendar. Same lib/events.ts rule this file's public counterpart follows.
  if (eventsError) console.error('admin/agenda: events query failed', eventsError)
  if (seriesError) console.error('admin/agenda: event_series query failed', seriesError)

  const categoryLabels = new Map((categories ?? []).map((c) => [c.slug, c.label]))

  return (
    <>
      <div className="mb-8 flex items-center justify-between">
        <h1 className="text-3xl">Agenda</h1>
        <Link href="/admin/agenda/nouveau"
          className="label-caps rounded-sm bg-foret px-5 py-2.5 font-semibold text-parchemin">
          Nouvel événement
        </Link>
      </div>

      {eventsError ? (
        <p className="text-secondaire">L&apos;agenda est momentanément indisponible.</p>
      ) : !events?.length ? (
        <p className="text-secondaire">Aucun événement pour le moment.</p>
      ) : (
        <ul className="divide-y divide-foret/10">
          {events.map((event) => (
            <li key={event.id} className="flex items-center gap-4 py-3">
              <Link href={`/admin/agenda/${event.id}`} className="font-serif text-lg text-foret hover:text-sauge">
                {event.title}
              </Link>
              <span className="text-sm text-secondaire">
                {formatParisDate(new Date(event.starts_at))}
              </span>
              <span className="text-sm text-secondaire">
                {categoryLabels.get(event.category_slug) ?? event.category_slug}
              </span>
              <span className="label-caps ml-auto text-secondaire">
                {VISIBILITY_LABELS[event.visibility] ?? event.visibility}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mb-8 mt-12 flex items-center justify-between">
        <h2 className="text-2xl text-foret">Séries récurrentes</h2>
        <Link href="/admin/agenda/series/nouveau"
          className="label-caps rounded-sm bg-foret px-5 py-2.5 font-semibold text-parchemin">
          Nouvelle série
        </Link>
      </div>

      {seriesError ? (
        <p className="text-secondaire">
          Les séries récurrentes sont momentanément indisponibles.
        </p>
      ) : !series?.length ? (
        <p className="text-secondaire">Aucune série récurrente pour le moment.</p>
      ) : (
        <ul className="divide-y divide-foret/10">
          {series.map((s) => (
            <li key={s.id} className="flex items-center gap-4 py-3">
              <Link href={`/admin/agenda/series/${s.id}`} className="font-serif text-lg text-foret hover:text-sauge">
                {s.title}
              </Link>
              <span className="text-sm text-secondaire">
                {WEEKDAY_LABELS[s.weekday] ?? s.weekday}, {formatTimeString(s.starts_time)}
                {s.ends_time ? ` – ${formatTimeString(s.ends_time)}` : ''}
              </span>
              <span className="text-sm text-secondaire">
                {formatSeasonDate(s.season_start)} → {formatSeasonDate(s.season_end)}
              </span>
              <span className="text-sm text-secondaire">
                {categoryLabels.get(s.category_slug) ?? s.category_slug}
              </span>
              <span className="label-caps ml-auto text-secondaire">
                {VISIBILITY_LABELS[s.visibility] ?? s.visibility}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
