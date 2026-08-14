import { describe, expect, it, beforeAll } from 'vitest'
import {
  anonClient,
  assertLocalSupabase,
  createMemberClient,
  createPublisherClient,
  deleteUser,
  serviceClient,
} from './helpers'

const ZERO = '00000000-0000-0000-0000-000000000000'
const IN_A_WEEK = new Date(Date.now() + 7 * 86_400_000).toISOString()

let eventId: string
let matinId: string
let apresMidiId: string

/**
 * createMemberClient leaves status at its 'pending' default, and
 * is_approved_member() requires 'approved'. Same local helper as
 * tests/rls/events.test.ts and tests/rls/directory.test.ts.
 */
async function approvedMember() {
  const { client, userId } = await createMemberClient()
  await serviceClient()
    .from('profiles')
    .update({ status: 'approved', approved_at: new Date().toISOString() })
    .eq('id', userId)
  return { client, userId }
}

/**
 * The parent event is deliberately `public`. A roster hidden beneath a
 * members-only event proves nothing: the parent would be hiding it. The
 * gate under test is that a *public* event's roster is still members-only.
 */
async function seedRoster() {
  assertLocalSupabase()
  const admin = serviceClient()

  await admin.from('events').delete().neq('id', ZERO)

  const { data: event, error: eventError } = await admin
    .from('events')
    .insert({
      slug: 'prix-general-test',
      title: 'Prix général (fixture)',
      category_slug: 'concours',
      visibility: 'public',
      starts_at: IN_A_WEEK,
    })
    .select('id')
    .single()
  if (eventError) throw eventError
  eventId = event!.id

  const { data: sessions, error: sessionError } = await admin
    .from('event_sessions')
    .insert([
      { event_id: eventId, session_date: '2026-05-16', slot: 'matin', target: 2 },
      { event_id: eventId, session_date: '2026-05-16', slot: 'apres_midi', target: 2 },
    ])
    .select('id, slot')
  if (sessionError) throw sessionError
  matinId = sessions!.find((s) => s.slot === 'matin')!.id
  apresMidiId = sessions!.find((s) => s.slot === 'apres_midi')!.id
}

beforeAll(seedRoster)

describe('an anonymous visitor', () => {
  it('sees no session of a public event', async () => {
    const { data } = await anonClient().from('event_sessions').select('id')
    // anon holds no grant on this table at all, so this comes back as 42501
    // with null data rather than an empty set. Either is a pass; a row is
    // the failure.
    expect(data ?? []).toHaveLength(0)
  })

  it('sees no signup', async () => {
    // A row must genuinely exist for this to prove anything. session_signups
    // is empty at this point in the file (seedRoster inserts no signups),
    // so an unseeded version of this test passes because there is nothing
    // to return, not because anon was refused — the exact flaw
    // tests/rls/events.test.ts documents as having survived a stripped-out
    // policy in cycle 2. Seed one signup via the service role, then confirm
    // anon still sees zero.
    const admin = serviceClient()
    const { userId } = await approvedMember()
    try {
      const { error: insertError } = await admin
        .from('session_signups')
        .insert({ session_id: matinId, profile_id: userId })
      expect(insertError).toBeNull()

      const { data } = await anonClient().from('session_signups').select('session_id')
      expect(data ?? []).toHaveLength(0)
    } finally {
      // Cascades the signup row away too (profile_id references profiles on
      // delete cascade), so the approved-member block starts clean.
      await deleteUser(userId)
    }
  })

  it('gets nothing from list_event_sessions', async () => {
    const { data, error } = await anonClient().rpc('list_event_sessions', { p_event_id: eventId })
    expect(data ?? []).toHaveLength(0)
    // An empty array alone does not say which layer refused anon: the
    // REVOKE on the function, or is_approved_member() inside it returning
    // zero rows. Asserting the error too names the REVOKE as the one
    // holding — silently losing it is the exact regression this cycle
    // produced once.
    expect(error).not.toBeNull()
  })
})

describe('a member who is not approved', () => {
  it('sees no session while pending', async () => {
    const { client, userId } = await createMemberClient() // status stays 'pending'
    try {
      const { data } = await client.from('event_sessions').select('id')
      expect(data ?? []).toHaveLength(0)
      const { data: rpc } = await client.rpc('list_event_sessions', { p_event_id: eventId })
      expect(rpc ?? []).toHaveLength(0)
    } finally {
      await deleteUser(userId)
    }
  })

  it('sees no session while suspended', async () => {
    const { client, userId } = await approvedMember()
    try {
      await serviceClient().from('profiles').update({ status: 'suspended' }).eq('id', userId)
      const { data } = await client.from('event_sessions').select('id')
      expect(data ?? []).toHaveLength(0)
      const { data: rpc } = await client.rpc('list_event_sessions', { p_event_id: eventId })
      expect(rpc ?? []).toHaveLength(0)
    } finally {
      await deleteUser(userId)
    }
  })

  it('cannot sign itself up while pending', async () => {
    const { client, userId } = await createMemberClient()
    try {
      const { error } = await client
        .from('session_signups')
        .insert({ session_id: matinId, profile_id: userId })
      expect(error).not.toBeNull()
    } finally {
      await deleteUser(userId)
    }
  })
})

describe('an approved member', () => {
  it('sees both sessions of the event', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { data } = await client.from('event_sessions').select('id')
      expect(data ?? []).toHaveLength(2)
    } finally {
      await deleteUser(userId)
    }
  })

  it('signs itself up', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { error } = await client
        .from('session_signups')
        .insert({ session_id: matinId, profile_id: userId })
      expect(error).toBeNull()
    } finally {
      await deleteUser(userId)
    }
  })

  it('cannot sign another member up', async () => {
    const { client, userId } = await approvedMember()
    const victim = await approvedMember()
    try {
      const { error } = await client
        .from('session_signups')
        .insert({ session_id: apresMidiId, profile_id: victim.userId })
      expect(error).not.toBeNull()

      // The refusal must be real, not a client-side illusion.
      const { data } = await serviceClient()
        .from('session_signups')
        .select('profile_id')
        .eq('session_id', apresMidiId)
        .eq('profile_id', victim.userId)
      expect(data ?? []).toHaveLength(0)
    } finally {
      await deleteUser(userId)
      await deleteUser(victim.userId)
    }
  })

  it('cannot remove another member from a session', async () => {
    const { client, userId } = await approvedMember()
    const victim = await approvedMember()
    try {
      await serviceClient()
        .from('session_signups')
        .insert({ session_id: matinId, profile_id: victim.userId })

      // A DELETE refused by RLS affects zero rows rather than erroring, so
      // the assertion that matters is that the row survived.
      await client
        .from('session_signups')
        .delete()
        .eq('session_id', matinId)
        .eq('profile_id', victim.userId)

      const { data } = await serviceClient()
        .from('session_signups')
        .select('profile_id')
        .eq('session_id', matinId)
        .eq('profile_id', victim.userId)
      expect(data ?? []).toHaveLength(1)
    } finally {
      await deleteUser(userId)
      await deleteUser(victim.userId)
    }
  })

  it('removes its own signup', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { error: setupError } = await client
        .from('session_signups')
        .insert({ session_id: matinId, profile_id: userId })
      expect(setupError).toBeNull()

      await client
        .from('session_signups')
        .delete()
        .eq('session_id', matinId)
        .eq('profile_id', userId)

      const { data } = await serviceClient()
        .from('session_signups')
        .select('profile_id')
        .eq('session_id', matinId)
        .eq('profile_id', userId)
      expect(data ?? []).toHaveLength(0)
    } finally {
      await deleteUser(userId)
    }
  })

  it('cannot create a session', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { error } = await client
        .from('event_sessions')
        .insert({ event_id: eventId, session_date: '2026-05-17', slot: 'matin' })
      expect(error).not.toBeNull()
    } finally {
      await deleteUser(userId)
    }
  })

  it('reads the roster with names through list_event_sessions', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { error: setupError } = await client
        .from('session_signups')
        .insert({ session_id: matinId, profile_id: userId })
      expect(setupError).toBeNull()

      const { data, error } = await client.rpc('list_event_sessions', { p_event_id: eventId })
      expect(error).toBeNull()

      // One local shape rather than an annotation per callback: `npm run
      // typecheck` covers tests/ (tsconfig includes **/*.ts), so a
      // per-callback parameter type would make every property read below a
      // type error.
      type RosterRow = {
        id: string
        slot: string
        member_ids: string[]
        member_names: string[]
      }
      // Scoped to the two fixture sessions rather than asserting on the
      // full result set: the publisher block below inserts a third session
      // on the same event and does not remove it, so an unscoped length
      // assertion here would only be green because this describe block
      // happens to run first in the file.
      const rows = ((data ?? []) as RosterRow[]).filter(
        (row) => row.id === matinId || row.id === apresMidiId,
      )
      expect(rows).toHaveLength(2)

      // Explicit slot ordering: matin first, and not by accident of the
      // alphabet.
      expect(rows.map((row) => row.slot)).toEqual(['matin', 'apres_midi'])

      const matin = rows.find((row) => row.id === matinId)!
      expect(matin.member_ids).toContain(userId)
      expect(matin.member_names).toHaveLength(1)

      const apresMidi = rows.find((row) => row.id === apresMidiId)!
      expect(apresMidi.member_ids).toEqual([])
    } finally {
      await deleteUser(userId)
    }
  })

  it('drops a suspended signee from the roster but keeps the session', async () => {
    // The board suspends someone mid-cycle; the half-day they signed up for
    // must not silently read as fully staffed. list_event_sessions()'s left
    // join to profiles carries `and p.status = 'approved'` for exactly this
    // (0010_session_rosters.sql) — same rule as list_directory() in 0008,
    // applied in the join's ON rather than the query's WHERE so the session
    // row itself survives a suspended signee instead of disappearing with
    // them.
    const reader = await approvedMember()
    const { client, userId } = await approvedMember()
    try {
      const { error: setupError } = await client
        .from('session_signups')
        .insert({ session_id: apresMidiId, profile_id: userId })
      expect(setupError).toBeNull()

      const { data: profile } = await serviceClient()
        .from('profiles')
        .select('display_name')
        .eq('id', userId)
        .single()
      const displayName = profile!.display_name as string

      await serviceClient().from('profiles').update({ status: 'suspended' }).eq('id', userId)

      const { data, error } = await reader.client.rpc('list_event_sessions', {
        p_event_id: eventId,
      })
      expect(error).toBeNull()

      type RosterRow = { id: string; member_ids: string[]; member_names: string[] }
      const row = ((data ?? []) as RosterRow[]).find((r) => r.id === apresMidiId)
      // The session itself must still come back...
      expect(row).toBeDefined()
      // ...but the suspended member's name and id must not.
      expect(row!.member_ids).not.toContain(userId)
      expect(row!.member_names).not.toContain(displayName)
    } finally {
      await deleteUser(userId)
      await deleteUser(reader.userId)
    }
  })
})

describe('a publisher', () => {
  it('creates a session', async () => {
    const { client, userId } = await createPublisherClient()
    let createdSessionId: string | null = null
    try {
      const { data, error } = await client
        .from('event_sessions')
        .insert({ event_id: eventId, session_date: '2026-05-18', slot: 'matin', target: 2 })
        .select('id')
        .single()
      expect(error).toBeNull()
      createdSessionId = data?.id ?? null
    } finally {
      // Leaving this session behind would grow the fixture's session count
      // for every later test in the file that reads all of the event's
      // sessions — clean it up rather than relying on file order to hide it.
      if (createdSessionId) {
        await serviceClient().from('event_sessions').delete().eq('id', createdSessionId)
      }
      await deleteUser(userId)
    }
  })

  it('gets both rows back from a bulk UPDATE...SELECT', async () => {
    // app/admin/agenda/permanences-actions.ts's updateSessions() tells
    // "matched nothing" from "matched everything" only by counting the rows
    // .update(patch).select('id') returns — and that return depends on a
    // SELECT *policy* existing on event_sessions, not merely a grant
    // (0010_session_rosters.sql:54-56 grants it under is_approved_member()).
    // Every publisher is necessarily an approved member, so this must always
    // come back with one row per id touched. If a later cycle narrows that
    // policy, updateSessions would start reporting every successful bulk
    // apply as "Aucune demi-journée modifiée." with nothing here to notice —
    // this test is what would turn red instead.
    const { client, userId } = await createPublisherClient()
    try {
      const { data, error } = await client
        .from('event_sessions')
        .update({ target: 3 })
        .in('id', [matinId, apresMidiId])
        .eq('event_id', eventId)
        .select('id')
      expect(error).toBeNull()
      expect(data).toHaveLength(2)
    } finally {
      // Restore the fixture's target so later tests in this file don't
      // inherit this write.
      await serviceClient()
        .from('event_sessions')
        .update({ target: 2 })
        .in('id', [matinId, apresMidiId])
      await deleteUser(userId)
    }
  })

  it('signs another member up and removes them again', async () => {
    const { client, userId } = await createPublisherClient()
    const member = await approvedMember()
    try {
      const { error } = await client
        .from('session_signups')
        .insert({ session_id: apresMidiId, profile_id: member.userId })
      expect(error).toBeNull()

      await client
        .from('session_signups')
        .delete()
        .eq('session_id', apresMidiId)
        .eq('profile_id', member.userId)

      const { data } = await serviceClient()
        .from('session_signups')
        .select('profile_id')
        .eq('session_id', apresMidiId)
        .eq('profile_id', member.userId)
      expect(data ?? []).toHaveLength(0)
    } finally {
      await deleteUser(userId)
      await deleteUser(member.userId)
    }
  })
})

describe('the schema itself', () => {
  it('refuses a duplicate half-day for the same event', async () => {
    const { error } = await serviceClient()
      .from('event_sessions')
      .insert({ event_id: eventId, session_date: '2026-05-16', slot: 'matin' })
    expect(error).not.toBeNull()
  })

  it('refuses a slot that is neither matin nor apres_midi', async () => {
    const { error } = await serviceClient()
      .from('event_sessions')
      .insert({ event_id: eventId, session_date: '2026-05-19', slot: 'soir' })
    expect(error).not.toBeNull()
  })

  it('refuses the same member twice on one session', async () => {
    const { userId } = await approvedMember()
    const admin = serviceClient()
    try {
      await admin.from('session_signups').insert({ session_id: matinId, profile_id: userId })
      const { error } = await admin
        .from('session_signups')
        .insert({ session_id: matinId, profile_id: userId })
      expect(error).not.toBeNull()
    } finally {
      await deleteUser(userId)
    }
  })
})
