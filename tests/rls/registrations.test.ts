import { describe, expect, it, beforeAll, afterAll } from 'vitest'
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

/**
 * Delete this file's events, which cascade to their sessions, signups and
 * registrations.
 *
 * Not housekeeping — it is load-bearing across suites. Every event seeded
 * here is `visibility: 'public'` and starts a week out, and the homepage
 * renders only the NEXT THREE upcoming public events. Left behind, these
 * three fill that list completely, and `tests/e2e/agenda.spec.ts`'s
 * "the homepage lists an upcoming public event" then fails looking for its
 * own fixture — for anyone who runs `npm test` before `npm run test:e2e`
 * without a `db reset` between them. The failure appears in a file this
 * cycle never touched, which is exactly why it cost an hour to place.
 *
 * `tests/rls/events.test.ts` has the same debt and leaves one such event;
 * one fits under the limit of three, so it never showed. Four does not.
 */
afterAll(async () => {
  assertLocalSupabase()
  await serviceClient().from('events').delete().like('slug', 'prix-general-inscription%')
})

/**
 * Every registration goes through the function; nothing inserts directly.
 *
 * register_for_session now returns jsonb — { result, session_date, slot,
 * event_title } — rather than bare text, so the action never has to trust
 * its own possibly-stale copy of the session's date/slot/title. This
 * helper unwraps `.result`, which is the only thing this file's existing
 * assertions (`toBe('ok')` etc.) ever compared against; nothing below
 * changes.
 */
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
  return (data as { result: string }).result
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
    // row lock removed, oversold on 60-80% of its 10 rounds across several
    // separate runs, and never oversold once across several runs with the
    // lock in place. Treating the miss rate as p ≈ 0.7 per round, 10
    // independent rounds gives a miss probability of roughly (1-0.7)^10 ≈
    // 6×10⁻⁶ — ten rounds is comfortably past the minimum that showed a
    // failure, with margin.
    //
    // That audit was run out-of-band (a modified copy of this test, run by
    // hand against a deliberately broken build) — this loop, on its own,
    // has no runtime evidence that any given round's two calls actually
    // overlapped on Postgres; its power to catch a regression rests on that
    // one-time measurement, not on anything this file can re-verify for
    // itself. Nobody involved fully knows *why* two calls issued together
    // via Promise.all sometimes fail to race inside this test runner even
    // though the identical calls reliably do race from a plain Node script
    // outside it — only that they do, empirically. Recording that
    // uncertainty here rather than only in the task report, since a future
    // change to the test tooling could silently change this number again.
    const admin = serviceClient()
    const ROUNDS = 10
    const overselds: number[] = []
    const rushEventIds: string[] = []
    for (let round = 0; round < ROUNDS; round++) {
      const { data: event, error: eventError } = await admin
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
      if (eventError) throw eventError
      rushEventIds.push(event!.id)

      const { data: session, error: sessionError } = await admin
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
      if (sessionError) throw sessionError

      const [a, b] = await Promise.all([
        register(session!.id, `rush-${round}-a@example.test`),
        register(session!.id, `rush-${round}-b@example.test`),
      ])

      // Checks both the strings register_for_session returned AND the real
      // row count — the loop previously inspected only the former, which
      // would miss a round that (in principle) reported exactly one 'ok'
      // while somehow leaving zero or two rows behind.
      const { count } = await admin
        .from('session_registrations')
        .select('id', { count: 'exact', head: true })
        .eq('session_id', session!.id)
      const oversold = [a, b].filter((r) => r === 'ok').length !== 1 || count !== 1
      if (oversold) overselds.push(round)
    }

    // Clean up rather than relying on another file's beforeAll to wipe
    // `events` — this test should not depend on run order across files.
    await admin.from('events').delete().in('id', rushEventIds)

    // Every round must have serialised to exactly one winner and exactly
    // one row; listing which rounds failed (rather than just a boolean)
    // keeps a future failure legible instead of a single opaque assertion.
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
    // openId's capacity (2) is a fixture constant, not something that
    // depends on file order; how many of those 2 places are taken by this
    // point does, so that half of the arithmetic is derived rather than
    // hard-coded — same reasoning as realRegistrationCount elsewhere in
    // this file.
    const openTaken = await realRegistrationCount(openId)
    const { data, error } = await anonClient().rpc('list_public_sessions', {
      p_event_id: eventId,
    })
    expect(error).toBeNull()
    const open = (data ?? []).find((row: { id: string }) => row.id === openId)
    expect(open.places_restantes).toBe(Math.max(2 - openTaken, 0))
    expect(JSON.stringify(data)).not.toContain('archer1@example.test')
    expect(JSON.stringify(data)).not.toContain('Durand')
  })

  it('computes a genuinely non-zero places_restantes, not just the greatest(...,0) floor', async () => {
    // The assertion above only ever exercises places_restantes at 0 (openId
    // is full by then), which is the one value `greatest(capacity - taken,
    // 0)` produces no matter how it is written — even backwards, as
    // `taken - capacity`, or reading the wrong column entirely. A fresh
    // session with exactly one of several places taken is the case that
    // actually proves the arithmetic a visiting archer reads on the page.
    const admin = serviceClient()
    const { data: event, error: eventError } = await admin
      .from('events')
      .insert({
        slug: 'prix-general-inscription-places-restantes',
        title: 'Prix général (fixture)',
        category_slug: 'concours',
        visibility: 'public',
        starts_at: IN_A_WEEK,
      })
      .select('id')
      .single()
    if (eventError) throw eventError

    const { data: session, error: sessionError } = await admin
      .from('event_sessions')
      .insert({
        event_id: event!.id,
        session_date: '2026-05-16',
        slot: 'matin',
        public_registration: true,
        public_capacity: 3,
      })
      .select('id')
      .single()
    if (sessionError) throw sessionError

    expect(await register(session!.id, 'places-restantes@example.test')).toBe('ok')

    const { data } = await anonClient().rpc('list_public_sessions', { p_event_id: event!.id })
    const row = (data ?? []).find((r: { id: string }) => r.id === session!.id)
    expect(row.places_restantes).toBe(2)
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
      // `authenticated` holds no grant at all on this table (same
      // treatment as anon and as registration_rate_limit) — reading and
      // cancelling both go exclusively through scoped functions. A hard
      // 42501-style refusal, not a filtered-empty result, is the correct
      // shape here, so both error and data are asserted.
      const { data, error } = await client.from('session_registrations').select('id')
      expect(error).not.toBeNull()
      expect(data ?? []).toHaveLength(0)
    } finally {
      await deleteUser(userId)
    }
  })

  it('cannot cancel a registration', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { data: victim } = await serviceClient()
        .from('session_registrations')
        .select('id')
        .eq('session_id', openId)
        .limit(1)
        .single()

      // cancel_registration is granted to authenticated broadly (same
      // pattern as list_session_registrations) and gates internally on
      // is_publisher(), so the call itself succeeds but must report failure
      // and must not touch the row.
      const { data, error } = await client.rpc('cancel_registration', {
        p_registration_id: victim!.id,
      })
      expect(error).toBeNull()
      expect(data).toBe(false)

      const { data: stillThere } = await serviceClient()
        .from('session_registrations')
        .select('id')
        .eq('id', victim!.id)
      expect(stillThere).toHaveLength(1)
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

describe('the roster does not fan out registrations against signups', () => {
  // 0011's list_event_sessions comment explains at length why
  // registration_count is a scalar subquery and not a third left join: a
  // join would fan out against session_signups and multiply every member's
  // name, and (less obviously) inflate registration_count by the number of
  // signups too. Nothing else in this file can catch that regression —
  // every other test here creates zero session_signups rows, so
  // member_ids/member_names are empty everywhere else, and a join-based
  // implementation would coincidentally produce the same (correct-looking)
  // registration_count when there are no signups to fan out against. This
  // is the one test with both a nonzero signup count and a nonzero
  // registration count on the same session, asserted together.
  it('reports the true registration count alongside a nonzero signup count', async () => {
    const admin = serviceClient()
    const { data: event, error: eventError } = await admin
      .from('events')
      .insert({
        slug: 'prix-general-inscription-fanout',
        title: 'Prix général (fixture)',
        category_slug: 'concours',
        visibility: 'public',
        starts_at: IN_A_WEEK,
      })
      .select('id')
      .single()
    if (eventError) throw eventError

    const { data: session, error: sessionError } = await admin
      .from('event_sessions')
      .insert({
        event_id: event!.id,
        session_date: '2026-05-16',
        slot: 'matin',
        public_registration: true,
        public_capacity: 5,
      })
      .select('id')
      .single()
    if (sessionError) throw sessionError

    const memberA = await approvedMember()
    const memberB = await approvedMember()
    try {
      const { error: signupError } = await admin.from('session_signups').insert([
        { session_id: session!.id, profile_id: memberA.userId },
        { session_id: session!.id, profile_id: memberB.userId },
      ])
      if (signupError) throw signupError

      expect(await register(session!.id, 'fanout-1@example.test')).toBe('ok')
      expect(await register(session!.id, 'fanout-2@example.test')).toBe('ok')
      expect(await register(session!.id, 'fanout-3@example.test')).toBe('ok')

      const { data } = await memberA.client.rpc('list_event_sessions', {
        p_event_id: event!.id,
      })
      const row = (data ?? []).find((r: { id: string }) => r.id === session!.id)
      expect(row.member_ids).toHaveLength(2)
      expect(row.registration_count).toBe(3)
    } finally {
      await deleteUser(memberA.userId)
      await deleteUser(memberB.userId)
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

  it('cannot read a registration directly — list_session_registrations is the sole read path', async () => {
    // Migration 0011 gives publishers no table-level grant at all on this
    // table (not even SELECT): they read registrants only through
    // list_session_registrations (asserted above), scoped to one session,
    // never a table-wide read, and cancel only through cancel_registration.
    // A raw select is a hard permission refusal, same shape as anon's.
    const { client, userId } = await createPublisherClient()
    try {
      const { data, error } = await client.from('session_registrations').select('id')
      expect(error).not.toBeNull()
      expect(data ?? []).toHaveLength(0)
    } finally {
      await deleteUser(userId)
    }
  })

  it('cancels a registration through cancel_registration, freeing the place', async () => {
    // Cancellation is a function call, not a table DELETE — see 0011's
    // comment on cancel_registration for why a direct DELETE policy was
    // tried and rejected (it silently deletes zero rows without a SELECT
    // policy, and a SELECT policy would expose every registrant's PII to
    // every publisher via raw PostgREST).
    const { client, userId } = await createPublisherClient()
    try {
      const { data: rows } = await serviceClient()
        .from('session_registrations')
        .select('id')
        .eq('session_id', openId)
        .eq('email', 'archer2@example.test')

      // The place must genuinely be gone before cancelling, or "freed by
      // the cancellation" is unproven — it could equally be file order that
      // left a spare place. openId's capacity is a fixture constant (2);
      // this confirms it is exhausted right now, not merely at some
      // earlier point in the file.
      expect(await register(openId, 'archer-should-be-complet@example.test')).toBe('complet')

      const { data: cancelled, error } = await client.rpc('cancel_registration', {
        p_registration_id: rows![0].id,
      })
      expect(error).toBeNull()
      expect(cancelled).toBe(true)

      const { data: gone } = await serviceClient()
        .from('session_registrations')
        .select('id')
        .eq('id', rows![0].id)
      expect(gone).toHaveLength(0)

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
    // Any error, including an unrelated one (a unique-constraint collision,
    // a dropped connection), would satisfy `not.toBeNull()`. Naming the
    // column pins this to the check constraint this test is actually about.
    expect(error!.message).toContain('public_capacity')
  })
})
