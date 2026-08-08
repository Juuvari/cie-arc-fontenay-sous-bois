import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { loadRoster } from '@/lib/rosters'
import { RosterEditor } from '@/components/admin/RosterEditor'

export const metadata = { title: 'Permanences' }

export default async function RosterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createServerClient()

  const { data: event, error } = await supabase
    .from('events')
    .select('id, slug, title')
    .eq('id', id)
    .maybeSingle()

  // Same rule as the event edit page: a query failure must not read as
  // "this event does not exist".
  if (error) {
    console.error(`admin/agenda/[id]/permanences: query failed for id "${id}"`, error)
    throw new Error('Impossible de charger cet événement.')
  }
  if (!event) notFound()

  const [{ sessions, unavailable }, { data: directory }] = await Promise.all([
    loadRoster(event.id),
    supabase.rpc('list_directory'),
  ])

  return (
    <RosterEditor
      eventId={event.id}
      eventSlug={event.slug}
      eventTitle={event.title}
      sessions={sessions}
      unavailable={unavailable}
      members={(directory ?? []).map((row) => ({
        id: row.id,
        displayName: row.display_name,
      }))}
    />
  )
}
