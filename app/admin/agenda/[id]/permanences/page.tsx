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

  // Open sessions, plus any closed session that still carries registrations
  // from before it was closed: un-ticking "Ouvert au public" must not strand
  // real people invisibly — the board still needs their names, emails and
  // phones to warn them, and still needs to be able to cancel them. A
  // gardening roster (never open, never registered) costs zero extra
  // round-trips either way.
  const sessionsNeedingRegistrants = sessions.filter(
    (session) => session.publicRegistration || session.registrationCount > 0,
  )

  const registrantEntries = await Promise.all(
    sessionsNeedingRegistrants.map(async (session) => {
      const { data, error } = await supabase.rpc('list_session_registrations', {
        p_session_id: session.id,
      })
      if (error) {
        // One session's list failing must not empty the whole screen — but
        // it must also not be indistinguishable from a session that
        // genuinely has no registrants. Passing [] here made
        // RegistrantList print "Aucune inscription externe." directly
        // beneath a "3/12" count from the query that DID succeed: the
        // board saw a self-contradicting card and reasonably concluded
        // three registrations were lost. null carries "could not load"
        // through to the component, which renders its own distinct
        // message for it.
        console.error(`list_session_registrations failed for "${session.id}":`, error)
        return [session.id, null] as const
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
