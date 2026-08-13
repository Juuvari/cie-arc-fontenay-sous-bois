import { createServerClient } from '@/lib/supabase/server'
import type { Slot } from '@/lib/sessions'

export type RosterSession = {
  id: string
  /** 'YYYY-MM-DD' */
  sessionDate: string
  slot: Slot
  target: number
  note: string
  memberIds: string[]
  memberNames: string[]
  publicRegistration: boolean
  publicCapacity: number
  registrationCount: number
}

/**
 * The roster for one event, as the caller is allowed to see it.
 *
 * There is no membership check here and there must not be one:
 * list_event_sessions() carries is_approved_member() in its own WHERE, so a
 * signed-in caller who is pending or suspended receives an empty list
 * rather than an error. A check in this file would be a second definition
 * of the rule, free to drift from the first.
 *
 * viewerId comes back alongside because the block needs it to decide which
 * button to show — never to decide what the caller may see.
 */
export async function loadRoster(
  eventId: string,
): Promise<{ sessions: RosterSession[]; viewerId: string | null; unavailable: boolean }> {
  const supabase = await createServerClient()

  const { data: userData } = await supabase.auth.getUser()
  const viewerId = userData?.user?.id ?? null

  // Not a membership check: `execute on list_event_sessions` is revoked
  // from `anon` at the database (supabase/migrations/0010_session_rosters.sql),
  // so an anonymous caller gets 42501 permission denied before RLS or
  // is_approved_member() ever runs. Skipping the call for a null viewer
  // only avoids a round-trip that is guaranteed to fail and a console.error
  // on every public event pageview — it cannot reveal a row Postgres would
  // otherwise refuse, because a signed-in-but-unapproved caller still makes
  // the call below and still gets the empty list is_approved_member()
  // produces. Do not delete this as a duplicate of that policy.
  if (!viewerId) return { sessions: [], viewerId: null, unavailable: false }

  const { data, error } = await supabase.rpc('list_event_sessions', { p_event_id: eventId })

  if (error) {
    // An outage must read as "unavailable", not as "this event has no
    // permanences" — silence here is the costliest wrong answer the block
    // can give during the permanences drive, because it tells a member
    // there is nothing to do.
    console.error(`loadRoster failed for event "${eventId}":`, error)
    return { sessions: [], viewerId, unavailable: true }
  }

  const sessions = (data ?? []).map((row) => ({
    id: row.id,
    sessionDate: row.session_date,
    slot: row.slot as Slot,
    target: row.target,
    note: row.note,
    memberIds: row.member_ids ?? [],
    memberNames: row.member_names ?? [],
    publicRegistration: row.public_registration,
    publicCapacity: row.public_capacity,
    registrationCount: row.registration_count,
  }))

  return { sessions, viewerId, unavailable: false }
}
