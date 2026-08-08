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
    const { data } = await anonClient().from('session_signups').select('session_id')
    expect(data ?? []).toHaveLength(0)
  })

  it('gets nothing from list_event_sessions', async () => {
    const { data } = await anonClient().rpc('list_event_sessions', { p_event_id: eventId })
    expect(data ?? []).toHaveLength(0)
  })
})

describe('a member who is not approved', () => {
  it('sees no session while pending', async () => {
    const { client, userId } = await createMemberClient() // status stays 'pending'
    const { data } = await client.from('event_sessions').select('id')
    expect(data ?? []).toHaveLength(0)
    const { data: rpc } = await client.rpc('list_event_sessions', { p_event_id: eventId })
    expect(rpc ?? []).toHaveLength(0)
    await deleteUser(userId)
  })

  it('sees no session while suspended', async () => {
    const { client, userId } = await approvedMember()
    await serviceClient().from('profiles').update({ status: 'suspended' }).eq('id', userId)
    const { data } = await client.from('event_sessions').select('id')
    expect(data ?? []).toHaveLength(0)
    const { data: rpc } = await client.rpc('list_event_sessions', { p_event_id: eventId })
    expect(rpc ?? []).toHaveLength(0)
    await deleteUser(userId)
  })

  it('cannot sign itself up while pending', async () => {
    const { client, userId } = await createMemberClient()
    const { error } = await client
      .from('session_signups')
      .insert({ session_id: matinId, profile_id: userId })
    expect(error).not.toBeNull()
    await deleteUser(userId)
  })
})

describe('an approved member', () => {
  it('sees both sessions of the event', async () => {
    const { client, userId } = await approvedMember()
    const { data } = await client.from('event_sessions').select('id')
    expect(data ?? []).toHaveLength(2)
    await deleteUser(userId)
  })

  it('signs itself up', async () => {
    const { client, userId } = await approvedMember()
    const { error } = await client
      .from('session_signups')
      .insert({ session_id: matinId, profile_id: userId })
    expect(error).toBeNull()
    await deleteUser(userId)
  })

  it('cannot sign another member up', async () => {
    const { client, userId } = await approvedMember()
    const victim = await approvedMember()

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

    await deleteUser(userId)
    await deleteUser(victim.userId)
  })

  it('cannot remove another member from a session', async () => {
    const { client, userId } = await approvedMember()
    const victim = await approvedMember()
    await serviceClient()
      .from('session_signups')
      .insert({ session_id: matinId, profile_id: victim.userId })

    // A DELETE refused by RLS affects zero rows rather than erroring, so the
    // assertion that matters is that the row survived.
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

    await deleteUser(userId)
    await deleteUser(victim.userId)
  })

  it('removes its own signup', async () => {
    const { client, userId } = await approvedMember()
    await client.from('session_signups').insert({ session_id: matinId, profile_id: userId })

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

    await deleteUser(userId)
  })

  it('cannot create a session', async () => {
    const { client, userId } = await approvedMember()
    const { error } = await client
      .from('event_sessions')
      .insert({ event_id: eventId, session_date: '2026-05-17', slot: 'matin' })
    expect(error).not.toBeNull()
    await deleteUser(userId)
  })

  it('reads the roster with names through list_event_sessions', async () => {
    const { client, userId } = await approvedMember()
    await client.from('session_signups').insert({ session_id: matinId, profile_id: userId })

    const { data, error } = await client.rpc('list_event_sessions', { p_event_id: eventId })
    expect(error).toBeNull()

    // One local shape rather than an annotation per callback: `npm run
    // typecheck` covers tests/ (tsconfig includes **/*.ts), so a per-callback
    // parameter type would make every property read below a type error.
    type RosterRow = {
      id: string
      slot: string
      member_ids: string[]
      member_names: string[]
    }
    const rows = (data ?? []) as RosterRow[]
    expect(rows).toHaveLength(2)

    // Explicit slot ordering: matin first, and not by accident of the alphabet.
    expect(rows.map((row) => row.slot)).toEqual(['matin', 'apres_midi'])

    const matin = rows.find((row) => row.id === matinId)!
    expect(matin.member_ids).toContain(userId)
    expect(matin.member_names).toHaveLength(1)

    const apresMidi = rows.find((row) => row.id === apresMidiId)!
    expect(apresMidi.member_ids).toEqual([])

    await deleteUser(userId)
  })
})

describe('a publisher', () => {
  it('creates a session', async () => {
    const { client, userId } = await createPublisherClient()
    const { error } = await client
      .from('event_sessions')
      .insert({ event_id: eventId, session_date: '2026-05-18', slot: 'matin', target: 2 })
    expect(error).toBeNull()
    await deleteUser(userId)
  })

  it('signs another member up and removes them again', async () => {
    const { client, userId } = await createPublisherClient()
    const member = await approvedMember()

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

    await deleteUser(userId)
    await deleteUser(member.userId)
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
    await admin.from('session_signups').insert({ session_id: matinId, profile_id: userId })
    const { error } = await admin
      .from('session_signups')
      .insert({ session_id: matinId, profile_id: userId })
    expect(error).not.toBeNull()
    await deleteUser(userId)
  })
})
