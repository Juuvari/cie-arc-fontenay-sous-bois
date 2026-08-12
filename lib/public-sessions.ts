import { createServerClient } from '@/lib/supabase/server'
import type { Slot } from '@/lib/sessions'

export type PublicSession = {
  id: string
  /** 'YYYY-MM-DD' */
  sessionDate: string
  slot: Slot
  note: string
  placesRestantes: number
}

/**
 * The half-days of one event that are open to the public, as anyone may see
 * them.
 *
 * Unlike loadRoster, this is called for anonymous visitors: execute on
 * list_public_sessions is granted to anon, and the function returns only
 * arithmetic — never a name, an email, or anything about who staffs the
 * session. There is no filtering here and there must not be any: the
 * function's own WHERE carries `s.public_registration`.
 */
export async function loadPublicSessions(eventId: string): Promise<PublicSession[]> {
  const supabase = await createServerClient()

  const { data, error } = await supabase.rpc('list_public_sessions', {
    p_event_id: eventId,
  })

  if (error) {
    // An outage must not offer a form that cannot work. Returning nothing
    // hides the block, which is honest: we cannot say how many places are
    // left, so we must not invite anyone to take one.
    console.error(`loadPublicSessions failed for event "${eventId}":`, error)
    return []
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    sessionDate: row.session_date,
    slot: row.slot as Slot,
    note: row.note,
    placesRestantes: row.places_restantes,
  }))
}
