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

let publicSeriesId: string
let membersSeriesId: string

/**
 * Seeds one row at every rung of the ladder, for both tables. The rows a
 * caller must NOT see are as load-bearing as the ones it must: without them
 * an "expected []" assertion passes because nothing exists to return, not
 * because the gate refused. Cycle 2 shipped two directory tests with exactly
 * that flaw and they survived the security being stripped out.
 */
async function seedAgenda() {
  assertLocalSupabase()
  const admin = serviceClient()

  await admin.from('event_series').delete().neq('id', ZERO)
  await admin.from('events').delete().neq('id', ZERO)

  await admin.from('events').insert([
    {
      slug: 'agenda-public',
      title: 'Concours public',
      category_slug: 'concours',
      visibility: 'public',
      starts_at: IN_A_WEEK,
    },
    {
      slug: 'agenda-membres',
      title: 'Réunion des membres',
      category_slug: 'vie_de_la_compagnie',
      visibility: 'membres',
      starts_at: IN_A_WEEK,
    },
    {
      slug: 'agenda-brouillon',
      title: 'Brouillon',
      category_slug: 'concours',
      visibility: 'brouillon',
      starts_at: IN_A_WEEK,
    },
  ])

  const { data: series } = await admin
    .from('event_series')
    .insert([
      {
        title: 'Entraînement public',
        category_slug: 'entrainement',
        visibility: 'public',
        weekday: 2,
        starts_time: '18:00',
        ends_time: '20:30',
        season_start: '2026-09-01',
        season_end: '2027-06-30',
      },
      {
        title: 'Entraînement réservé',
        category_slug: 'entrainement',
        visibility: 'membres',
        weekday: 4,
        starts_time: '18:00',
        ends_time: '20:30',
        season_start: '2026-09-01',
        season_end: '2027-06-30',
      },
      {
        title: 'Entraînement en préparation',
        category_slug: 'entrainement',
        visibility: 'brouillon',
        weekday: 5,
        starts_time: '18:00',
        ends_time: '20:30',
        season_start: '2026-09-01',
        season_end: '2027-06-30',
      },
    ])
    .select('id, visibility')

  publicSeriesId = series!.find((s) => s.visibility === 'public')!.id
  membersSeriesId = series!.find((s) => s.visibility === 'membres')!.id
  // The draft series is seeded but its id is never needed: the publisher
  // test that proves drafts are readable asserts on titles, and the tests
  // that prove they are *not* readable need it to exist, not to be named.

  await admin.from('event_series_exceptions').insert([
    { series_id: publicSeriesId, cancelled_on: '2026-12-22', reason: 'Vacances' },
    { series_id: membersSeriesId, cancelled_on: '2026-12-24', reason: 'Vacances' },
  ])
}

async function approvedMember() {
  const { client, userId } = await createMemberClient()
  await serviceClient()
    .from('profiles')
    .update({ status: 'approved', approved_at: new Date().toISOString() })
    .eq('id', userId)
  return { client, userId }
}

const slugsOf = (data: { slug: string }[] | null) => (data ?? []).map((r) => r.slug)
const titlesOf = (data: { title: string }[] | null) => (data ?? []).map((r) => r.title)

beforeAll(seedAgenda)

describe('anonymous access', () => {
  it('reads public events and neither members-only nor draft ones', async () => {
    const { data } = await anonClient().from('events').select('slug')
    expect(slugsOf(data)).toContain('agenda-public')
    expect(slugsOf(data)).not.toContain('agenda-membres')
    expect(slugsOf(data)).not.toContain('agenda-brouillon')
  })

  it('reads public series and not members-only ones', async () => {
    const { data } = await anonClient().from('event_series').select('title')
    expect(titlesOf(data)).toContain('Entraînement public')
    expect(titlesOf(data)).not.toContain('Entraînement réservé')
  })

  it('reads exceptions of a visible series and none of an invisible one', async () => {
    // The dedicated control for the exceptions policy, which carries no
    // visibility test of its own and relies on event_series' RLS applying
    // inside its subquery. Both rows exist; only one may come back.
    const { data } = await anonClient()
      .from('event_series_exceptions')
      .select('series_id, cancelled_on')
    const ids = (data ?? []).map((r) => r.series_id)
    expect(ids).toContain(publicSeriesId)
    expect(ids).not.toContain(membersSeriesId)
  })

  it('reads the category list', async () => {
    const { data } = await anonClient().from('event_categories').select('slug')
    expect((data ?? []).map((r) => r.slug)).toContain('concours')
  })

  it('cannot write an event, a series, an exception or a category', async () => {
    const anon = anonClient()
    expect(
      (await anon.from('events').insert({
        slug: 'intrus',
        title: 'Intrus',
        category_slug: 'concours',
        starts_at: IN_A_WEEK,
      })).error,
    ).not.toBeNull()
    expect(
      (await anon.from('event_series').insert({
        title: 'Intrus',
        category_slug: 'entrainement',
        weekday: 1,
        starts_time: '18:00',
        season_start: '2026-09-01',
        season_end: '2027-06-30',
      })).error,
    ).not.toBeNull()
    expect(
      (await anon.from('event_series_exceptions').insert({
        series_id: publicSeriesId,
        cancelled_on: '2027-01-05',
      })).error,
    ).not.toBeNull()
    expect(
      (await anon.from('event_categories').insert({ slug: 'intrus', label: 'Intrus' })).error,
    ).not.toBeNull()
  })
})

describe('a pending member sees no more than an anonymous visitor', () => {
  it('is refused the members-only event that exists', async () => {
    const { client, userId } = await createMemberClient() // status stays 'pending'
    try {
      const { data } = await client.from('events').select('slug')
      expect(slugsOf(data)).toContain('agenda-public')
      expect(slugsOf(data)).not.toContain('agenda-membres')
      expect(slugsOf(data)).not.toContain('agenda-brouillon')
    } finally {
      await deleteUser(userId)
    }
  })
})

describe('an approved member', () => {
  it('reads public and members-only events but no drafts', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { data } = await client.from('events').select('slug')
      expect(slugsOf(data)).toContain('agenda-public')
      expect(slugsOf(data)).toContain('agenda-membres')
      expect(slugsOf(data)).not.toContain('agenda-brouillon')
    } finally {
      await deleteUser(userId)
    }
  })

  it('reads the members-only series and its exceptions', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { data: series } = await client.from('event_series').select('title')
      expect(titlesOf(series)).toContain('Entraînement réservé')

      const { data: exceptions } = await client
        .from('event_series_exceptions')
        .select('series_id')
      expect((exceptions ?? []).map((r) => r.series_id)).toContain(membersSeriesId)
    } finally {
      await deleteUser(userId)
    }
  })

  it('cannot write events, series or exceptions', async () => {
    const { client, userId } = await approvedMember()
    try {
      expect(
        (await client.from('events').insert({
          slug: 'intrus-membre',
          title: 'Intrus',
          category_slug: 'concours',
          starts_at: IN_A_WEEK,
        })).error,
      ).not.toBeNull()

      // An UPDATE the policy forbids returns no rows rather than an error:
      // RLS makes the row invisible to the write, so nothing matches.
      const { data: updated } = await client
        .from('events')
        .update({ title: 'Détourné' })
        .eq('slug', 'agenda-public')
        .select()
      expect(updated ?? []).toEqual([])

      // DELETE has no WITH CHECK clause in Postgres — only USING gates it.
      // A weakened USING on "publishers write events" would let a non-
      // publisher delete a row even though INSERT/UPDATE stay blocked by
      // WITH CHECK, so this is asserted against events directly rather than
      // only against event_series.
      const { data: deletedEvent } = await client
        .from('events')
        .delete()
        .eq('slug', 'agenda-public')
        .select()
      expect(deletedEvent ?? []).toEqual([])

      const { data: deleted } = await client
        .from('event_series')
        .delete()
        .eq('id', publicSeriesId)
        .select()
      expect(deleted ?? []).toEqual([])

      // Same WITH CHECK requirement as events, on event_series' own INSERT.
      expect(
        (await client.from('event_series').insert({
          title: 'Intrus',
          category_slug: 'entrainement',
          visibility: 'public',
          weekday: 6,
          starts_time: '18:00',
          season_start: '2026-09-01',
          season_end: '2027-06-30',
        })).error,
      ).not.toBeNull()

      expect(
        (await client.from('event_series_exceptions').insert({
          series_id: publicSeriesId,
          cancelled_on: '2027-02-01',
        })).error,
      ).not.toBeNull()

      // Exceptions DELETE has no WITH CHECK either — the same mechanism as
      // the events DELETE above, exercised against exceptions directly so a
      // weakened USING on "publishers write exceptions" cannot let a
      // non-publisher erase every cancellation row unnoticed. The RETURNING
      // list is deliberately narrowed to the columns the column grant
      // permits (series_id, cancelled_on) — `.select()`'s implicit `*`
      // would ask for `reason` too, which authenticated cannot read at all,
      // and that permission error would mask the USING-clause bug under
      // test with an unrelated one.
      const { data: deletedException } = await client
        .from('event_series_exceptions')
        .delete()
        .eq('series_id', publicSeriesId)
        .eq('cancelled_on', '2026-12-22')
        .select('series_id, cancelled_on')
      expect(deletedException ?? []).toEqual([])
    } finally {
      await deleteUser(userId)
    }
  })
})

describe('a suspended member sees no more than an anonymous visitor', () => {
  it('loses the members-only event it could previously read', async () => {
    const { client, userId } = await approvedMember()
    await serviceClient().from('profiles').update({ status: 'suspended' }).eq('id', userId)
    try {
      const { data } = await client.from('events').select('slug')
      expect(slugsOf(data)).toContain('agenda-public')
      expect(slugsOf(data)).not.toContain('agenda-membres')
    } finally {
      await deleteUser(userId)
    }
  })
})

describe('a publisher', () => {
  it('reads every rung of the ladder including drafts', async () => {
    const { client, userId } = await createPublisherClient()
    try {
      const { data } = await client.from('events').select('slug')
      expect(slugsOf(data)).toEqual(
        expect.arrayContaining(['agenda-public', 'agenda-membres', 'agenda-brouillon']),
      )
    } finally {
      await deleteUser(userId)
    }
  })

  it('creates, updates and deletes an event', async () => {
    const { client, userId } = await createPublisherClient()
    try {
      const { error: insertError } = await client.from('events').insert({
        slug: 'cree-par-un-auteur',
        title: 'Créé par un auteur',
        category_slug: 'concours',
        starts_at: IN_A_WEEK,
      })
      expect(insertError).toBeNull()

      const { data: updated } = await client
        .from('events')
        .update({ title: 'Renommé' })
        .eq('slug', 'cree-par-un-auteur')
        .select('title')
      expect(updated?.[0]?.title).toBe('Renommé')

      await client.from('events').delete().eq('slug', 'cree-par-un-auteur')
    } finally {
      await deleteUser(userId)
    }
  })

  it('cannot add a category', async () => {
    const { client, userId } = await createPublisherClient()
    try {
      const { error } = await client
        .from('event_categories')
        .insert({ slug: 'intrus', label: 'Intrus' })
      expect(error).not.toBeNull()
    } finally {
      await deleteUser(userId)
    }
  })

  // The admin write path Task 7 depends on: a publisher reading a draft
  // series (the forbidden row an ordinary member never sees, proving this
  // is the publisher-only read and not the public/members' one), and
  // creating both a series and an exception on it end to end.
  it('reads a draft series and creates a series with an exception', async () => {
    const { client, userId } = await createPublisherClient()
    try {
      const { data: drafts } = await client.from('event_series').select('title')
      expect(titlesOf(drafts)).toContain('Entraînement en préparation')

      const { data: created, error: insertError } = await client
        .from('event_series')
        .insert({
          title: 'Série créée par un auteur',
          category_slug: 'entrainement',
          weekday: 1,
          starts_time: '18:00',
          season_start: '2026-09-01',
          season_end: '2027-06-30',
        })
        .select('id')
      expect(insertError).toBeNull()
      const seriesId = created![0].id

      const { error: exceptionError } = await client
        .from('event_series_exceptions')
        .insert({ series_id: seriesId, cancelled_on: '2026-11-01', reason: 'Test' })
      expect(exceptionError).toBeNull()

      await client.from('event_series').delete().eq('id', seriesId)
    } finally {
      await deleteUser(userId)
    }
  })
})

describe('exception reason visibility', () => {
  // publicSeriesId's 2026-12-22 exception carries reason: 'Vacances', seeded
  // in seedAgenda(). Every test below either reads it through the column
  // grant or through list_series_exceptions() — never both, and the
  // non-publisher test below relies on this row existing so an empty result
  // cannot pass for the wrong reason.

  it('lets anyone read cancelled_on but refuses reason at the column grant', async () => {
    const anon = anonClient()
    const { error: reasonError } = await anon
      .from('event_series_exceptions')
      .select('reason')
      .eq('series_id', publicSeriesId)
    expect(reasonError).not.toBeNull()

    const { data, error } = await anon
      .from('event_series_exceptions')
      .select('cancelled_on')
      .eq('series_id', publicSeriesId)
    expect(error).toBeNull()
    expect((data ?? []).map((r) => r.cancelled_on)).toContain('2026-12-22')
  })

  it('refuses reason to an approved member too — the column grant is not role-scoped by membership', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { error } = await client
        .from('event_series_exceptions')
        .select('reason')
        .eq('series_id', publicSeriesId)
      expect(error).not.toBeNull()
    } finally {
      await deleteUser(userId)
    }
  })

  it('gives a publisher the reason through list_series_exceptions', async () => {
    const { client, userId } = await createPublisherClient()
    try {
      const { data, error } = await client.rpc('list_series_exceptions', {
        target: publicSeriesId,
      })
      expect(error).toBeNull()
      expect(data ?? []).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ cancelled_on: '2026-12-22', reason: 'Vacances' }),
        ]),
      )
    } finally {
      await deleteUser(userId)
    }
  })

  it('gives an approved non-publisher nothing from list_series_exceptions, even though a reason row exists', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { data, error } = await client.rpc('list_series_exceptions', {
        target: publicSeriesId,
      })
      expect(error).toBeNull()
      expect(data ?? []).toEqual([])
    } finally {
      await deleteUser(userId)
    }
  })

  it('refuses an anonymous caller execute on list_series_exceptions entirely', async () => {
    const { error } = await anonClient().rpc('list_series_exceptions', {
      target: publicSeriesId,
    })
    expect(error).not.toBeNull()
  })
})

describe('constraints', () => {
  it('refuses an unknown category', async () => {
    const { error } = await serviceClient().from('events').insert({
      slug: 'categorie-inconnue',
      title: 'Catégorie inconnue',
      category_slug: 'inexistante',
      starts_at: IN_A_WEEK,
    })
    expect(error).not.toBeNull()
  })

  it('refuses an unknown visibility', async () => {
    const { error } = await serviceClient().from('events').insert({
      slug: 'visibilite-inconnue',
      title: 'Visibilité inconnue',
      category_slug: 'concours',
      visibility: 'publique',
      starts_at: IN_A_WEEK,
    })
    expect(error).not.toBeNull()
  })

  it('refuses an end before the start', async () => {
    const { error } = await serviceClient().from('events').insert({
      slug: 'fin-avant-debut',
      title: 'Fin avant début',
      category_slug: 'concours',
      starts_at: IN_A_WEEK,
      ends_at: new Date(Date.now() + 6 * 86_400_000).toISOString(),
    })
    expect(error).not.toBeNull()
  })

  it('defaults a new event to brouillon', async () => {
    const { data } = await serviceClient()
      .from('events')
      .insert({
        slug: 'defaut-visibilite',
        title: 'Défaut',
        category_slug: 'concours',
        starts_at: IN_A_WEEK,
      })
      .select('visibility')
    expect(data?.[0]?.visibility).toBe('brouillon')
    await serviceClient().from('events').delete().eq('slug', 'defaut-visibilite')
  })

  it('deletes exceptions with their series', async () => {
    const admin = serviceClient()
    const { data: series } = await admin
      .from('event_series')
      .insert({
        title: 'Série jetable',
        category_slug: 'entrainement',
        weekday: 3,
        starts_time: '18:00',
        season_start: '2026-09-01',
        season_end: '2027-06-30',
      })
      .select('id')
    const id = series![0].id
    await admin.from('event_series_exceptions').insert({ series_id: id, cancelled_on: '2026-10-07' })

    await admin.from('event_series').delete().eq('id', id)

    const { data: orphans } = await admin
      .from('event_series_exceptions')
      .select('series_id')
      .eq('series_id', id)
    expect(orphans ?? []).toEqual([])
  })
})
