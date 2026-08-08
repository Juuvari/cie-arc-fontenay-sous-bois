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
}

/**
 * The roster for one event, as the caller is allowed to see it.
 *
 * There is no membership check here and there must not be one:
 * list_event_sessions() carries is_approved_member() in its own WHERE, so a
 * visitor, a pending member and a suspended member all receive an empty
 * list rather than an error. A check in this file would be a second
 * definition of the rule, free to drift from the first.
 *
 * viewerId comes back alongside because the block needs it to decide which
 * button to show — never to decide what the caller may see.
 */
export async function loadRoster(
  eventId: string,
): Promise<{ sessions: RosterSession[]; viewerId: string | null }> {
  const supabase = await createServerClient()

  const [{ data: userData }, { data, error }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc('list_event_sessions', { p_event_id: eventId }),
  ])

  if (error) {
    // An outage must not read as "this event has no permanences".
    console.error(`loadRoster failed for event "${eventId}":`, error)
    return { sessions: [], viewerId: userData?.user?.id ?? null }
  }

  const sessions = (data ?? []).map((row) => ({
    id: row.id,
    sessionDate: row.session_date,
    slot: row.slot as Slot,
    target: row.target,
    note: row.note,
    memberIds: row.member_ids ?? [],
    memberNames: row.member_names ?? [],
  }))

  return { sessions, viewerId: userData?.user?.id ?? null }
}
