import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { EventEditor } from '@/components/admin/EventEditor'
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

  const [{ data: event }, { data: categories }] = await Promise.all([
    supabase
      .from('events')
      .select(
        'id, title, excerpt, place, category_slug, content, starts_at, ends_at, all_day, visibility',
      )
      .eq('id', id)
      .maybeSingle(),
    supabase.from('event_categories').select('slug, label').order('sort_order'),
  ])

  if (!event) notFound()

  const starts = toDateAndTimeInputs(new Date(event.starts_at))
  const ends = event.ends_at ? toDateAndTimeInputs(new Date(event.ends_at)) : null

  return (
    <>
      <h1 className="mb-8 text-3xl">Modifier l&apos;événement</h1>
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
          startsTime: starts.time,
          endsDate: ends?.date ?? '',
          endsTime: ends?.time ?? '',
          allDay: event.all_day,
          visibility: event.visibility as 'brouillon' | 'membres' | 'public',
        }}
      />
    </>
  )
}
