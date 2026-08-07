import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { SeriesEditor } from '@/components/admin/SeriesEditor'
import type { TipTapDoc } from '@/lib/tiptap/render'

export const metadata = { title: 'Modifier une série récurrente' }

export default async function EditSeriesPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createServerClient()

  const [
    { data: series, error: seriesError },
    { data: categories },
    { data: exceptionRows },
  ] = await Promise.all([
    supabase
      .from('event_series')
      .select(
        'id, title, excerpt, place, category_slug, content, visibility, weekday, starts_time, ends_time, season_start, season_end',
      )
      .eq('id', id)
      .maybeSingle(),
    supabase.from('event_categories').select('slug, label').order('sort_order'),
    // reason reaches the caller only through this RPC — see the grants
    // comment in supabase/migrations/0009_events.sql. A direct .select() on
    // event_series_exceptions, including for a publisher, fails with 42501.
    supabase.rpc('list_series_exceptions', { target: id }),
  ])

  // Same rule as the event edit page: a query failure must not read as "this
  // series does not exist". notFound() only fires once we know the read
  // succeeded and simply found nothing.
  if (seriesError) {
    console.error(`admin/agenda/series/[id]: query failed for id "${id}"`, seriesError)
    throw new Error('Impossible de charger cette série récurrente.')
  }
  if (!series) notFound()

  return (
    <>
      <h1 className="mb-8 text-3xl">Modifier la série récurrente</h1>
      <SeriesEditor
        categories={categories ?? []}
        initial={{
          id: series.id,
          title: series.title,
          excerpt: series.excerpt,
          place: series.place,
          categorySlug: series.category_slug,
          content: series.content as unknown as TipTapDoc,
          visibility: series.visibility as 'brouillon' | 'membres' | 'public',
          weekday: series.weekday,
          // Postgres returns `time` as 'HH:MM:SS'; <input type="time"> wants
          // 'HH:MM'. Trimmed here rather than in the server action, which
          // must accept whatever a replayed request sends.
          startsTime: series.starts_time.slice(0, 5),
          endsTime: series.ends_time ? series.ends_time.slice(0, 5) : '',
          seasonStart: series.season_start,
          seasonEnd: series.season_end,
        }}
        exceptions={(exceptionRows ?? []).map((row) => ({
          cancelledOn: row.cancelled_on,
          reason: row.reason,
        }))}
      />
    </>
  )
}
