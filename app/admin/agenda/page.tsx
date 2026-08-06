import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { formatParisDate } from '@/lib/paris-time'

export const metadata = { title: 'Agenda' }

const VISIBILITY_LABELS: Record<string, string> = {
  brouillon: 'Brouillon',
  membres: 'Réservé aux membres',
  public: 'Public',
}

export default async function AdminAgendaPage() {
  const supabase = await createServerClient()

  const [{ data: events }, { data: categories }] = await Promise.all([
    supabase
      .from('events')
      .select('id, title, starts_at, category_slug, visibility')
      .order('starts_at', { ascending: false }),
    supabase.from('event_categories').select('slug, label'),
  ])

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

      {!events?.length ? (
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
    </>
  )
}
