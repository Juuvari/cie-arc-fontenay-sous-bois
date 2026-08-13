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
    // Two error shapes must NOT be conflated, and this is where the review
    // that landed item 2 of the final-review pass drew the line:
    //
    //   - "This feature is not on this database yet." A deploy that ships
    //     the app code before migration 0011 makes list_public_sessions
    //     undefined (Postgres 42883, undefined_function) or its EXECUTE
    //     grant to anon not yet applied (42501, insufficient_privilege, or
    //     PostgREST's own PGRST202 for "function not found in schema
    //     cache"). None of these is an outage — the function simply is not
    //     there yet, on THIS database, for THIS deploy. Every public event
    //     page must render exactly as it did before this branch: no
    //     "Inscription" section at all, the same as an event whose
    //     permanences are internal (the club's range gardening, for
    //     instance). That is the constraint that outranks the feature.
    //   - Anything else — a dropped connection, a timeout, a genuine
    //     server-side failure — is a real outage. The visitor must be told,
    //     not met with silence that reads as "the club takes no outside
    //     entries at all" (the same mistake loadRoster avoids in
    //     lib/rosters.ts).
    //
    // Collapsing these two into one branch is exactly what happened before
    // this fix: every RPC error, including "not deployed yet", produced the
    // outage message on every single public event page in the site.
    const NOT_DEPLOYED_CODES = new Set(['42883', '42501', 'PGRST202'])
    if (NOT_DEPLOYED_CODES.has(error.code ?? '')) {
      console.error(
        `loadPublicSessions: list_public_sessions unavailable on this database (code ${error.code}) for event "${eventId}" — treating as not deployed, not an outage`,
      )
      return { sessions: [], unavailable: false }
    }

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
