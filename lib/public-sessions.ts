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
export async function loadPublicSessions(
  eventId: string,
): Promise<{ sessions: PublicSession[]; unavailable: boolean }> {
  const supabase = await createServerClient()

  const { data, error } = await supabase.rpc('list_public_sessions', {
    p_event_id: eventId,
  })

  if (error) {
    // An outage must read as "unavailable", not as "this event has no
    // public session" — the latter is what an empty array otherwise means,
    // and it is the costlier wrong answer: it tells a visiting archer the
    // club takes no outside entries at all, same mistake loadRoster avoids
    // in lib/rosters.ts. The block still must not offer a form that cannot
    // work, so the form stays suppressed either way — only the heading and
    // an explanatory sentence are shown during an outage.
    console.error(`loadPublicSessions failed for event "${eventId}":`, error)
    return { sessions: [], unavailable: true }
  }

  const sessions = (data ?? []).map((row) => ({
    id: row.id,
    sessionDate: row.session_date,
    slot: row.slot as Slot,
    note: row.note,
    placesRestantes: row.places_restantes,
  }))

  return { sessions, unavailable: false }
}
