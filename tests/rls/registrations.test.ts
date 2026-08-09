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
let openId: string      // public_registration = true, capacity 2
let closedId: string    // the defaults — the gardening case
let onePlaceId: string  // capacity 1, for the concurrency test

async function approvedMember() {
  const { client, userId } = await createMemberClient()
  await serviceClient()
    .from('profiles')
    .update({ status: 'approved', approved_at: new Date().toISOString() })
    .eq('id', userId)
  return { client, userId }
}

async function seed() {
  assertLocalSupabase()
  const admin = serviceClient()

  await admin.from('events').delete().neq('id', ZERO)

  const { data: event, error: eventError } = await admin
    .from('events')
    .insert({
      slug: 'prix-general-inscription',
      title: 'Prix général (fixture)',
      category_slug: 'concours',
      visibility: 'public',
      starts_at: IN_A_WEEK,
    })
    .select('id')
    .single()
  if (eventError) throw eventError
  eventId = event!.id

  // Three separate inserts rather than one batch. PostgREST derives a
  // single shared column list for a batch insert from the union of keys
  // across all rows in it, so a row that omits a key a sibling row sets
  // (e.g. closedId omitting public_registration/public_capacity while
  // openId sets them) would receive an explicit NULL for that column
  // instead of falling through to the table's default — and event_sessions'
  // columns here are not-null, so that NULL would fail the insert. Doing
  // one insert per row keeps closedId a true exercise of the schema
  // defaults, which is the entire point of that fixture.
  const { data: open, error: openError } = await admin
    .from('event_sessions')
    .insert({
      event_id: eventId,
      session_date: '2026-05-16',
      slot: 'matin',
      target: 2,
      note: 'accueil au pas de tir',
      public_registration: true,
      public_capacity: 2,
    })
    .select('id')
    .single()
  if (openError) throw openError
  openId = open!.id

  // Deliberately created with NO public columns set, so it exercises the
  // defaults. This is the club's range-gardening permanence.
  const { data: closed, error: closedError } = await admin
    .from('event_sessions')
    .insert({ event_id: eventId, session_date: '2026-05-16', slot: 'apres_midi', target: 2 })
    .select('id')
    .single()
  if (closedError) throw closedError
  closedId = closed!.id

  const { data: onePlace, error: onePlaceError } = await admin
    .from('event_sessions')
    .insert({
      event_id: eventId,
      session_date: '2026-05-17',
      slot: 'matin',
      public_registration: true,
      public_capacity: 1,
    })
    .select('id')
    .single()
  if (onePlaceError) throw onePlaceError
  onePlaceId = onePlace!.id
}

beforeAll(seed)

/** Every registration goes through the function; nothing inserts directly. */
async function register(sessionId: string, email: string, club = 'Compagnie de Vincennes') {
  const { data, error } = await serviceClient().rpc('register_for_session', {
    p_session_id: sessionId,
    p_first_name: 'Camille',
    p_last_name: 'Durand',
    p_email: email,
    p_phone: '0600000000',
    p_club: club,
  })
  if (error) throw error
  return data as string
}

/**
 * Counts real rows via the service role rather than hard-coding an
 * expectation that depends on how many earlier tests in this file
 * registered against `sessionId` — the same file-order coupling flagged as
 * a Minor on tests/rls/sessions.test.ts last cycle.
 */
async function realRegistrationCount(sessionId: string): Promise<number> {
  const { count, error } = await serviceClient()
    .from('session_registrations')
    .select('id', { count: 'exact', head: true })
    .eq('session_id', sessionId)
  if (error) throw error
  return count ?? 0
}

describe('the defaults — a session nobody opened to the public', () => {
  // This is the guard for the club's OTHER uses of permanences (range
  // gardening, and whatever comes next). If this block ever fails, a change
  // has started assuming every session belongs to the prix général.
  it('is closed, and says so rather than "complet"', async () => {
    expect(await register(closedId, 'jardinage@example.test')).toBe('ferme')
  })

  it('is invisible to list_public_sessions', async () => {
    const { data } = await anonClient().rpc('list_public_sessions', { p_event_id: eventId })
    const ids = (data ?? []).map((row: { id: string }) => row.id)
    expect(ids).not.toContain(closedId)
    expect(ids).toContain(openId)
  })

  it('still appears on the members’ roster', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { data } = await client.rpc('list_event_sessions', { p_event_id: eventId })
      const ids = (data ?? []).map((row: { id: string }) => row.id)
      expect(ids).toContain(closedId)
    } finally {
      await deleteUser(userId)
    }
  })
})

describe('register_for_session', () => {
  it('accepts a first registration', async () => {
    expect(await register(openId, 'archer1@example.test')).toBe('ok')
  })

  it('refuses the same email twice, whatever the case', async () => {
    expect(await register(openId, 'Archer1@Example.test')).toBe('doublon')
  })

  it('returns ferme for a session that does not exist', async () => {
    // Same answer as a closed session: a stranger must not be able to probe
    // which session ids are real.
    expect(await register(ZERO, 'nobody@example.test')).toBe('ferme')
  })

  it('refuses once the places are gone', async () => {
    expect(await register(openId, 'archer2@example.test')).toBe('ok')
    expect(await register(openId, 'archer3@example.test')).toBe('complet')
  })

  it('serialises two simultaneous registrations for the last place', async () => {
    // THE test of this cycle. Without `for update`, both calls read 0 of 1
    // and both insert, and two archers arrive for one place.
    //
    // A single Promise.all([callA, callB]) against one fixed session, tried
    // once, is not reliable proof: under this project's test runner the two
    // requests do not always land on Postgres closely enough together to
    // race, so that shape passed even with `for update` deleted from
    // register_for_session — a green test that could not have caught the
    // regression it exists for. Repeating the race against a *fresh*
    // one-place session on every round, many times over, does catch it
    // reliably: an audit of this exact loop, run against a build with the
    // row lock removed, oversold on the large majority of its 10 rounds
    // every time it was tried, and never oversold once with the lock in
    // place. Ten rounds is deliberately more than the minimum that showed a
    // failure, for margin.
    const admin = serviceClient()
    const ROUNDS = 10
    const overselds: number[] = []
    for (let round = 0; round < ROUNDS; round++) {
      const { data: event } = await admin
        .from('events')
        .insert({
          slug: `prix-general-inscription-rush-${round}`,
          title: 'Prix général (fixture)',
          category_slug: 'concours',
          visibility: 'public',
          starts_at: IN_A_WEEK,
        })
        .select('id')
        .single()
      const { data: session } = await admin
        .from('event_sessions')
        .insert({
          event_id: event!.id,
          session_date: '2026-05-17',
          slot: 'matin',
          public_registration: true,
          public_capacity: 1,
        })
        .select('id')
        .single()

      const [a, b] = await Promise.all([
        register(session!.id, `rush-${round}-a@example.test`),
        register(session!.id, `rush-${round}-b@example.test`),
      ])
      if ([a, b].filter((r) => r === 'ok').length !== 1) overselds.push(round)
    }

    // Every round must have serialised to exactly one winner; listing which
    // rounds failed (rather than just a boolean) keeps a future failure
    // legible instead of a single opaque assertion.
    expect(overselds).toEqual([])
  })

  it('the one-place fixture itself still exercises the original two-call shape', async () => {
    // Keeps the cycle's original, simplest expression of the rule as a
    // second, independent check: exactly one of two simultaneous calls
    // against onePlaceId succeeds. See the test above for why this shape
    // alone is not trusted to catch a missing row lock.
    const [a, b] = await Promise.all([
      register(onePlaceId, 'rush-a@example.test'),
      register(onePlaceId, 'rush-b@example.test'),
    ])
    expect([a, b].filter((r) => r === 'ok')).toHaveLength(1)
    expect([a, b].filter((r) => r === 'complet')).toHaveLength(1)

    const { count } = await serviceClient()
      .from('session_registrations')
      .select('id', { count: 'exact', head: true })
      .eq('session_id', onePlaceId)
    expect(count).toBe(1)
  })
})

describe('an anonymous visitor', () => {
  it('cannot read a registration', async () => {
    // Rows exist by now — the assertion is a refusal, not an empty table.
    const { data, error } = await anonClient().from('session_registrations').select('id')
    expect(data ?? []).toHaveLength(0)
    expect(error).not.toBeNull()
  })

  it('cannot call register_for_session', async () => {
    const { error } = await anonClient().rpc('register_for_session', {
      p_session_id: openId,
      p_first_name: 'A',
      p_last_name: 'B',
      p_email: 'direct@example.test',
      p_phone: '0600000000',
      p_club: 'X',
    })
    expect(error).not.toBeNull()
  })

  it('sees places remaining but no member and no registrant', async () => {
    const { data, error } = await anonClient().rpc('list_public_sessions', {
      p_event_id: eventId,
    })
    expect(error).toBeNull()
    const open = (data ?? []).find((row: { id: string }) => row.id === openId)
    expect(open.places_restantes).toBe(0)
    expect(JSON.stringify(data)).not.toContain('archer1@example.test')
    expect(JSON.stringify(data)).not.toContain('Durand')
  })

  it('cannot read the rate-limit table', async () => {
    const { data, error } = await anonClient().from('registration_rate_limit').select('id')
    expect(data ?? []).toHaveLength(0)
    expect(error).not.toBeNull()
  })
})

describe('an approved member who is not a publisher', () => {
  it('cannot read registrations directly', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { data } = await client.from('session_registrations').select('id')
      expect(data ?? []).toHaveLength(0)
    } finally {
      await deleteUser(userId)
    }
  })

  it('gets nothing from list_session_registrations', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { data } = await client.rpc('list_session_registrations', { p_session_id: openId })
      expect(data ?? []).toHaveLength(0)
    } finally {
      await deleteUser(userId)
    }
  })

  it('cannot call register_for_session', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { error } = await client.rpc('register_for_session', {
        p_session_id: openId,
        p_first_name: 'A',
        p_last_name: 'B',
        p_email: 'member-direct@example.test',
        p_phone: '0600000000',
        p_club: 'X',
      })
      expect(error).not.toBeNull()
    } finally {
      await deleteUser(userId)
    }
  })

  it('sees a registration count on the roster, without any detail', async () => {
    const { client, userId } = await approvedMember()
    try {
      const expectedCount = await realRegistrationCount(openId)
      const { data } = await client.rpc('list_event_sessions', { p_event_id: eventId })
      const open = (data ?? []).find((row: { id: string }) => row.id === openId)
      expect(open.registration_count).toBe(expectedCount)
      expect(open.public_registration).toBe(true)
      expect(open.public_capacity).toBe(2)
      expect(JSON.stringify(data)).not.toContain('archer1@example.test')
    } finally {
      await deleteUser(userId)
    }
  })
})

describe('a publisher', () => {
  it('reads the registrants through list_session_registrations', async () => {
    const { client, userId } = await createPublisherClient()
    try {
      const expectedCount = await realRegistrationCount(openId)
      const { data, error } = await client.rpc('list_session_registrations', {
        p_session_id: openId,
      })
      expect(error).toBeNull()
      expect((data ?? []).length).toBe(expectedCount)
      const emails = (data ?? []).map((row: { email: string }) => row.email)
      expect(emails).toContain('archer1@example.test')
    } finally {
      await deleteUser(userId)
    }
  })

  it('deletes a registration, freeing the place', async () => {
    const { client, userId } = await createPublisherClient()
    try {
      const { data: rows } = await serviceClient()
        .from('session_registrations')
        .select('id')
        .eq('session_id', openId)
        .eq('email', 'archer2@example.test')

      const { error } = await client
        .from('session_registrations')
        .delete()
        .eq('id', rows![0].id)
      expect(error).toBeNull()

      expect(await register(openId, 'archer4@example.test')).toBe('ok')
    } finally {
      await deleteUser(userId)
    }
  })
})

describe('the schema itself', () => {
  it('cascades registrations when the session goes', async () => {
    const admin = serviceClient()
    const { data: session } = await admin
      .from('event_sessions')
      .insert({
        event_id: eventId,
        session_date: '2026-05-18',
        slot: 'matin',
        public_registration: true,
        public_capacity: 5,
      })
      .select('id')
      .single()

    expect(await register(session!.id, 'cascade@example.test')).toBe('ok')
    await admin.from('event_sessions').delete().eq('id', session!.id)

    const { count } = await admin
      .from('session_registrations')
      .select('id', { count: 'exact', head: true })
      .eq('email', 'cascade@example.test')
    expect(count).toBe(0)
  })

  it('refuses a negative capacity', async () => {
    const { error } = await serviceClient()
      .from('event_sessions')
      .insert({
        event_id: eventId,
        session_date: '2026-05-19',
        slot: 'matin',
        public_capacity: -1,
      })
    expect(error).not.toBeNull()
  })
})
