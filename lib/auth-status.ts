import type { SupabaseClient, User } from '@supabase/supabase-js'
import type { Database } from './supabase/types'

export type MemberStatus = 'pending' | 'approved' | 'suspended'

export type AuthContext = {
  status: MemberStatus | null
  hasProfileDetails: boolean
  emailConfirmed: boolean
}

/**
 * Where an authenticated user belongs, or null to let them through.
 * Suspended members share the waiting page with pending ones: it explains
 * their situation and offers the club's contact details, which is more
 * useful than a dead end.
 */
export function destinationFor(context: AuthContext): string | null {
  if (context.status === null) return '/connexion'
  if (!context.hasProfileDetails) return '/inscription/complement'
  if (context.status !== 'approved') return '/compte/en-attente'
  return null
}

export type WaitingState = 'unconfirmed' | 'pending' | 'suspended'

/**
 * Which of the three states /compte/en-attente shows. Only reachable for
 * 'pending' and 'suspended' — destinationFor lets 'approved' members
 * through before this would ever run for them.
 *
 * Status is checked before email confirmation, not after: a suspended
 * member whose email happens to be unconfirmed (an admin can suspend a
 * still-pending signup directly, with no confirmation precondition) needs
 * the club, not their inbox. Showing "check your inbox" there would send
 * them to fix a problem that was never the actual blocker — confirming
 * would change nothing, and the resulting confusion is exactly the
 * "I signed up and nothing happened" support email this page exists to
 * prevent.
 */
export function waitingStateFor(input: {
  status: MemberStatus
  emailConfirmed: boolean
}): WaitingState {
  if (input.status === 'suspended') return 'suspended'
  if (!input.emailConfirmed) return 'unconfirmed'
  return 'pending'
}

/**
 * Whether a profile has been through the complement step. Neither source
 * column is safe to read alone:
 *
 * - handle_new_user() (0001_initial_schema.sql) always sets display_name —
 *   to the email's local part when no metadata is supplied — so it is
 *   never null, even for a signup that has never seen the complement form.
 * - approve_member() (0005_member_admin_functions.sql) nulls
 *   signup_message on approval, as a one-time review artifact. Reading
 *   signup_message alone would make every approved member look
 *   "incomplete" again and bounce them back to /inscription/complement.
 *
 * approved_at is the durable signal: it is set once, on first approval,
 * and nothing ever clears it again (not suspend_member, not
 * reinstate_member) — so it keeps reading as "complete" through a later
 * suspension too.
 */
export function hasProfileDetails(profile: {
  signupMessage: string | null
  approvedAt: string | null
}): boolean {
  return profile.signupMessage !== null || profile.approvedAt !== null
}

/**
 * Fetches the one profile row a routing decision needs and assembles it
 * into an AuthContext. Shared by every page that has to decide "does this
 * signed-in user belong here" — app/(public)/inscription/complement/page.tsx
 * and app/(public)/compte/en-attente/page.tsx today, Task 5's OAuth
 * callback next — so the fetch-then-derive logic (and the status-column
 * narrowing, see hasProfileDetails's docstring) has exactly one definition
 * instead of drifting across copies.
 *
 * A missing profile row (should not happen — handle_new_user() always
 * creates one — but the type is nullable) reads as status: null, the same
 * as no session at all: destinationFor sends both to /connexion.
 */
export async function getAuthContext(
  supabase: SupabaseClient<Database>,
  user: User,
): Promise<AuthContext> {
  const { data: profile } = await supabase
    .from('profiles')
    .select('status, signup_message, approved_at')
    .eq('id', user.id)
    .maybeSingle()

  // The status column is a checked text column ('pending' | 'approved' |
  // 'suspended'), not a Postgres enum, so the generated Supabase types
  // widen it to `string`. Safe to narrow: the database CHECK constraint
  // (0004_member_accounts.sql) guarantees no other value can be stored.
  return {
    status: (profile?.status as MemberStatus | undefined) ?? null,
    hasProfileDetails: hasProfileDetails({
      signupMessage: profile?.signup_message ?? null,
      approvedAt: profile?.approved_at ?? null,
    }),
    emailConfirmed: Boolean(user.email_confirmed_at),
  }
}
