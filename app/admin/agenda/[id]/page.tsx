import { notFound } from 'next/navigation'
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { EventEditor } from '@/components/admin/EventEditor'
import { DeleteEventButton } from '@/components/admin/DeleteEventButton'
import { parisParts } from '@/lib/paris-time'
import type { TipTapDoc } from '@/lib/tiptap/render'

export const metadata = { title: 'Modifier un événement' }

/** Split a stored instant into the `<input type="date">` / `<input
 * type="time">` values an admin would have typed, read as Paris wall clock —
 * the inverse of lib/admin/events.ts's toParisInstant(). */
function toDateAndTimeInputs(instant: Date): { date: string; time: string } {
  const { year, month, day, hours, minutes } = parisParts(instant)
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    date: `${year}-${pad(month)}-${pad(day)}`,
    time: `${pad(hours)}:${pad(minutes)}`,
  }
}

export default async function EditEventPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createServerClient()

  const [{ data: event, error: eventError }, { data: categories }] = await Promise.all([
    supabase
      .from('events')
      .select(
        'id, title, excerpt, place, category_slug, content, starts_at, ends_at, all_day, visibility',
      )
      .eq('id', id)
      .maybeSingle(),
    supabase.from('event_categories').select('slug, label').order('sort_order'),
  ])

  // A query failure must not 404 an outage (lib/events.ts states this rule
  // for its own reads; this page has the same read and must honour it too):
  // notFound() only when the query succeeded and genuinely found nothing.
  // The thrown error surfaces through app/admin/error.tsx rather than
  // telling a publisher their event does not exist when it's the database
  // that's unreachable.
  if (eventError) {
    console.error(`admin/agenda/[id]: query failed for id "${id}"`, eventError)
    throw new Error('Impossible de charger cet événement.')
  }
  if (!event) notFound()

  const starts = toDateAndTimeInputs(new Date(event.starts_at))
  const ends = event.ends_at ? toDateAndTimeInputs(new Date(event.ends_at)) : null

  return (
    <>
      <h1 className="mb-2 text-3xl">Modifier l&apos;événement</h1>
      <Link
        href={`/admin/agenda/${id}/permanences`}
        className="mb-8 inline-block label-caps text-foret underline"
      >
        Gérer les permanences
      </Link>
      <EventEditor
        categories={categories ?? []}
        initial={{
          id: event.id,
          title: event.title,
          excerpt: event.excerpt,
          place: event.place,
          categorySlug: event.category_slug,
          content: event.content as unknown as TipTapDoc,
          startsDate: starts.date,
          // Left blank rather than showing the stored "00:00" for an
          // all-day event: the time field is only disabled, not removed
          // from the form, so a pre-filled "00:00" would silently become
          // the saved start time the moment "Journée entière" is unchecked
          // and the admin doesn't happen to touch the field.
          startsTime: event.all_day ? '' : starts.time,
          endsDate: ends?.date ?? '',
          endsTime: event.all_day ? '' : (ends?.time ?? ''),
          allDay: event.all_day,
          visibility: event.visibility as 'brouillon' | 'membres' | 'public',
        }}
      />
      <div className="mt-6">
        <DeleteEventButton id={event.id} title={event.title} />
      </div>
    </>
  )
}
