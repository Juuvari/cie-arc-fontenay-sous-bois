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
