import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { loadRoster } from '@/lib/rosters'
import { RosterEditor } from '@/components/admin/RosterEditor'
import type { Registrant } from '@/components/admin/RegistrantList'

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

  // Only the open sessions: a members-only permanence has no registrants and
  // asking for them would be a round-trip per gardening session.
  const openSessions = sessions.filter((session) => session.publicRegistration)

  const registrantEntries = await Promise.all(
    openSessions.map(async (session) => {
      const { data, error } = await supabase.rpc('list_session_registrations', {
        p_session_id: session.id,
      })
      if (error) {
        // One session's list failing must not empty the whole screen.
        console.error(`list_session_registrations failed for "${session.id}":`, error)
        return [session.id, [] as Registrant[]] as const
      }
      return [
        session.id,
        (data ?? []).map((row) => ({
          id: row.id,
          firstName: row.first_name,
          lastName: row.last_name,
          email: row.email,
          phone: row.phone,
          club: row.club,
          createdAt: row.created_at,
        })),
      ] as const
    }),
  )

  const registrants = Object.fromEntries(registrantEntries)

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
      registrants={registrants}
    />
  )
}
