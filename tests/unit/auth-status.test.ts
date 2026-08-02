import { describe, it, expect, vi } from 'vitest'
import { destinationFor, getAuthContext, hasProfileDetails, waitingStateFor } from '@/lib/auth-status'
import type { User } from '@supabase/supabase-js'

describe('destinationFor', () => {
  it('sends an unauthenticated visitor to the login page', () => {
    expect(destinationFor({ status: null, hasProfileDetails: false, emailConfirmed: false }))
      .toBe('/connexion')
  })

  it('sends a signed-up user with no details to the complement step', () => {
    expect(destinationFor({ status: 'pending', hasProfileDetails: false, emailConfirmed: true }))
      .toBe('/inscription/complement')
  })

  it('sends a completed pending user to the waiting page', () => {
    expect(destinationFor({ status: 'pending', hasProfileDetails: true, emailConfirmed: true }))
      .toBe('/compte/en-attente')
  })

  it('sends a pending user with an unconfirmed email to the waiting page', () => {
    expect(destinationFor({ status: 'pending', hasProfileDetails: true, emailConfirmed: false }))
      .toBe('/compte/en-attente')
  })

  it('sends a suspended member to the waiting page', () => {
    expect(destinationFor({ status: 'suspended', hasProfileDetails: true, emailConfirmed: true }))
      .toBe('/compte/en-attente')
  })

  it('lets an approved member through', () => {
    expect(destinationFor({ status: 'approved', hasProfileDetails: true, emailConfirmed: true }))
      .toBeNull()
  })

  it('requires the complement step even when details are missing on an approved account', () => {
    expect(destinationFor({ status: 'approved', hasProfileDetails: false, emailConfirmed: true }))
      .toBe('/inscription/complement')
  })
})

describe('waitingStateFor', () => {
  it('shows the unconfirmed-email state for a pending member who has not confirmed', () => {
    expect(waitingStateFor({ status: 'pending', emailConfirmed: false })).toBe('unconfirmed')
  })

  it('shows the pending-review state for a pending, confirmed member', () => {
    expect(waitingStateFor({ status: 'pending', emailConfirmed: true })).toBe('pending')
  })

  it('shows the suspended state for a suspended member', () => {
    expect(waitingStateFor({ status: 'suspended', emailConfirmed: true })).toBe('suspended')
  })

  // A suspended member whose email was never confirmed is possible — an
  // admin can suspend a still-pending signup directly (suspend_member has
  // no confirmation precondition). Status wins: suspension is a deliberate
  // admin action with one resolution (contact the club), whereas "confirm
  // your email" is something the member could act on but which would
  // change nothing here — showing it to a suspended member sends them off
  // to fix a problem that was never the actual blocker, which is exactly
  // the confused-support-email failure mode this page exists to prevent.
  it('shows the suspended state even when the email was never confirmed', () => {
    expect(waitingStateFor({ status: 'suspended', emailConfirmed: false })).toBe('suspended')
  })
})

describe('hasProfileDetails', () => {
  // handle_new_user() (0001_initial_schema.sql) always sets display_name to
  // a fallback (the email's local part) when no metadata is supplied, so a
  // fresh self-signup already has a non-null display_name. signup_message
  // is the only field that is genuinely null until completeProfile runs.
  it('is false for a fresh signup that has not completed the complement step', () => {
    expect(hasProfileDetails({ signupMessage: null, approvedAt: null })).toBe(false)
  })

  it('is true once signup_message has been written', () => {
    expect(hasProfileDetails({ signupMessage: 'Licence 123456.', approvedAt: null }))
      .toBe(true)
  })

  // approve_member() (0005_member_admin_functions.sql) nulls signup_message
  // on approval — it's a one-time review artifact, not meant to persist.
  // Without approved_at as a second, durable signal, every approved member
  // would read as "incomplete" forever and get bounced back to
  // /inscription/complement on every visit to /compte/en-attente.
  it('stays true after approval nulls signup_message, via approved_at', () => {
    expect(hasProfileDetails({ signupMessage: null, approvedAt: '2026-01-01T00:00:00Z' }))
      .toBe(true)
  })

  // suspend_member() does not clear approved_at, so a member who was
  // approved and later suspended must not be sent back through the
  // complement step either.
  it('stays true for a member suspended after a prior approval', () => {
    expect(hasProfileDetails({ signupMessage: null, approvedAt: '2026-01-01T00:00:00Z' }))
      .toBe(true)
  })
})

// Fake Supabase client covering only the chain getAuthContext actually
// calls: from('profiles').select(...).eq('id', ...).maybeSingle(). Shared
// by both pages that previously duplicated this fetch-then-destinationFor
// block (app/(public)/inscription/complement/page.tsx and
// app/(public)/compte/en-attente/page.tsx), and by Task 5's OAuth callback.
function fakeSupabase(profile: {
  status: string
  signup_message: string | null
  approved_at: string | null
} | null) {
  const maybeSingle = vi.fn(async () => ({ data: profile }))
  const eq = vi.fn(() => ({ maybeSingle }))
  const select = vi.fn(() => ({ eq }))
  const from = vi.fn(() => ({ select }))
  return { client: { from } as never, from, select, eq, maybeSingle }
}

function fakeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    ...overrides,
  } as User
}

describe('getAuthContext', () => {
  it('reads exactly status, signup_message and approved_at, scoped to the given user', async () => {
    const { client, from, select, eq } = fakeSupabase({
      status: 'pending',
      signup_message: 'Licence 123456.',
      approved_at: null,
    })

    await getAuthContext(client, fakeUser({ id: 'user-42' }))

    expect(from).toHaveBeenCalledWith('profiles')
    expect(select).toHaveBeenCalledWith('status, signup_message, approved_at')
    expect(eq).toHaveBeenCalledWith('id', 'user-42')
  })

  it('builds a complete AuthContext from a profile row', async () => {
    const { client } = fakeSupabase({
      status: 'pending',
      signup_message: 'Licence 123456.',
      approved_at: null,
    })

    expect(await getAuthContext(client, fakeUser())).toEqual({
      status: 'pending',
      hasProfileDetails: true,
      emailConfirmed: true,
    })
  })

  it('reflects an unconfirmed email from the user, independent of the profile row', async () => {
    const { client } = fakeSupabase({
      status: 'pending',
      signup_message: null,
      approved_at: null,
    })

    expect(await getAuthContext(client, fakeUser({ email_confirmed_at: undefined })))
      .toEqual({ status: 'pending', hasProfileDetails: false, emailConfirmed: false })
  })

  it('treats a missing profile row as an unauthenticated context', async () => {
    const { client } = fakeSupabase(null)

    expect(await getAuthContext(client, fakeUser())).toEqual({
      status: null,
      hasProfileDetails: false,
      emailConfirmed: true,
    })
  })
})
