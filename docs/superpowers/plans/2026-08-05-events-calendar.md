# Events and Calendar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the club's year a home — one-off events, recurring training, a public agenda and a members' agenda, both rendered as a list or a month grid.

**Architecture:** Four new tables (`event_categories`, `events`, `event_series`, `event_series_exceptions`) with row-level security as the only access boundary, exactly as in cycles 1 and 2. Recurring training is stored as a rule plus cancelled dates and expanded into occurrences by a pure TypeScript function that never sees a visibility value. Two list routes whose audience is fixed by their path, and one detail route where RLS decides what the caller gets.

**Tech Stack:** Next.js 16.2.12 (App Router, server components, server actions), React 19.2.4, Supabase (Postgres + RLS + GoTrue), TipTap 3, Tailwind 4, Vitest, Playwright. **No new dependencies.**

## Global Constraints

Copied from `docs/superpowers/specs/2026-08-05-events-calendar-design.md`. Every task's requirements implicitly include this section.

- **This is not the Next.js you know.** Per `AGENTS.md`, read the relevant guide in `node_modules/next/dist/docs/` before writing route code. In this version `params` and `searchParams` are Promises and `cookies()` is async.
- **French throughout.** Every user-facing string and every route segment is French. Code identifiers, comments and commit messages are English.
- **No invented content.** The club is real. The only rows any migration writes are the four category labels below. No sample events, no placeholder names, no fabricated dates.
- **The four seeded categories, verbatim:** `concours` / "Concours" / 1; `entrainement` / "Entraînement" / 2; `tradition` / "Tradition" / 3; `vie_de_la_compagnie` / "Vie de la compagnie" / 4.
- **The visibility ladder, verbatim:** `brouillon`, `membres`, `public`. Default `brouillon`.
- **RLS is the only access boundary.** Never re-check access in application code, and never treat a layout's early return as a data barrier — Next renders a page in parallel with its layout, so an early return hides pixels, not data.
- **Narrowing is not filtering.** A query may add a `WHERE` that removes rows RLS would have allowed (the public route showing only `public` events). It may never add rows, and it may never be the reason a row is hidden.
- **All times render in `Europe/Paris`**, fixed, never the viewer's locale.
- **Every gate test seeds both a permitted row and a forbidden one.** An empty result must be impossible for the wrong reason. Cycle 2 shipped two directory tests that passed with the security stripped out because the only row in the table belonged to the unauthorised caller.
- **Every RLS gate gets a negative control:** break the clause, confirm the test fails, restore it. Report the observed failure in your report file.
- **Assertions must target values that could not be true before the write.** Cycle 2 shipped a `toContainText('Roy')` that matched the row's own `<select>` options and was true before the server action did anything.
- **New e2e fixtures must tear themselves down.** `gallery.spec.ts` and `publishing.spec.ts` do not, and a second local run without `npx supabase db reset` fails. Do not add to that.
- **Nothing in this cycle is statically rendered.** Every public page already goes through `createServerClient()`, which awaits `cookies()`. Do not try to make a page static.
- Test commands: `npm test` (unit + RLS), `npm run test:e2e`, `npm run lint`, `npm run typecheck`, `npm run build`. RLS tests need the local stack running (`npx supabase start`).

---

## File Structure

**Created**

| File | Responsibility |
|---|---|
| `supabase/migrations/0009_events.sql` | Four tables, grants, RLS policies, seeded categories |
| `lib/paris-time.ts` | Civil-time ↔ instant conversion and formatting for `Europe/Paris`. The single home for timezone correctness |
| `lib/recurrence.ts` | `expandSeries` — pure rule → occurrences |
| `lib/agenda-params.ts` | Parsing and building `?vue=` and `?mois=` |
| `lib/month-grid.ts` | Pure month → weeks-of-days grid |
| `lib/events.ts` | Reads for the public, members' and detail surfaces |
| `lib/admin/events.ts` | Admin reads and slug suggestion |
| `components/agenda/Agenda.tsx` | Picks list or grid, renders the toolbar |
| `components/agenda/EventList.tsx` | Chronological list grouped by month |
| `components/agenda/MonthGrid.tsx` | The `<table>` month view |
| `components/admin/EventEditor.tsx` | One-off event form |
| `components/admin/SeriesEditor.tsx` | Series form with inline cancelled dates |
| `components/home/UpcomingEvents.tsx` | Homepage section |
| `app/(public)/agenda/page.tsx` | Public agenda |
| `app/(public)/agenda/[slug]/page.tsx` | Event detail, RLS-decided |
| `app/(public)/espace-membres/agenda/page.tsx` | Members' agenda |
| `app/admin/agenda/page.tsx` | Admin list of events and series |
| `app/admin/agenda/actions.ts` | Server actions for both |
| `app/admin/agenda/nouveau/page.tsx`, `app/admin/agenda/[id]/page.tsx` | Event editor routes |
| `app/admin/agenda/series/nouveau/page.tsx`, `app/admin/agenda/series/[id]/page.tsx` | Series editor routes |
| `tests/rls/events.test.ts` | The security gate |
| `tests/unit/paris-time.test.ts`, `tests/unit/recurrence.test.ts` | DST and expansion |
| `tests/unit/agenda-params.test.ts`, `tests/unit/month-grid.test.ts` | Pure helpers |
| `tests/e2e/agenda.spec.ts` | Leak test and the user journeys |

**Modified:** `lib/nav.ts`, `lib/supabase/types.ts` (regenerated), `components/admin/AdminNav.tsx`, `app/(public)/espace-membres/page.tsx`, `app/(public)/page.tsx`, `tests/rls/helpers.ts`.

---

## Task 1: Schema, grants, policies and the RLS suite

**Files:**
- Create: `supabase/migrations/0009_events.sql`
- Create: `tests/rls/events.test.ts`
- Modify: `tests/rls/helpers.ts` (add `createPublisherClient`)
- Regenerate: `lib/supabase/types.ts`

**Interfaces:**
- Consumes: `public.is_publisher()`, `public.is_approved_member()`, `public.touch_updated_at()` — all exist (migrations `0001`, `0004`).
- Produces: tables `event_categories(slug, label, sort_order)`, `events`, `event_series`, `event_series_exceptions` with the columns written below. Later tasks read these exact column names.

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/0009_events.sql`:

```sql
-- Cycle 3. The club's year: one-off events, recurring series, and the
-- categories both belong to.

-- The club's own vocabulary. A table rather than a CHECK constraint because
-- the club's assembly may revise this list: adding or renaming a category
-- must be an INSERT in the dashboard, not a migration and a deploy. This is
-- deliberately unlike lib/club-titles.ts, where the titles are a fixed
-- tradition and belong in code.
create table public.event_categories (
  slug text primary key,
  label text not null,
  -- Not named `position`: that is a Postgres function name, and a column
  -- sharing it reads ambiguously in every query touching this table.
  sort_order smallint not null default 0
);

insert into public.event_categories (slug, label, sort_order) values
  ('concours', 'Concours', 1),
  ('entrainement', 'Entraînement', 2),
  ('tradition', 'Tradition', 3),
  ('vie_de_la_compagnie', 'Vie de la compagnie', 4);

-- One-off events. Shaped after public.posts on purpose, so the TipTap
-- editor, the allowlist renderer and lib/slug.ts all transfer unchanged.
create table public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  excerpt text not null default '',
  content jsonb not null default '{"type":"doc","content":[]}'::jsonb,
  category_slug text not null
    references public.event_categories on update cascade,
  place text not null default '',
  -- One ladder, not two columns. Folding audience and draft state together
  -- removes the "published but visible to nobody" state from existence.
  visibility text not null default 'brouillon'
    check (visibility in ('brouillon', 'membres', 'public')),
  starts_at timestamptz not null,
  ends_at timestamptz,
  -- So an event need not invent a time it does not have. "Saint Sébastien,
  -- samedi" is a real way for the club to describe its year; a starts_at of
  -- 00:00 rendered as "00h00" would be a lie the schema caused.
  all_day boolean not null default false,
  author_id uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_ends_after_starts
    check (ends_at is null or ends_at >= starts_at)
);

create index events_agenda_idx on public.events (visibility, starts_at);

create trigger events_touch_updated_at
  before update on public.events
  for each row execute function public.touch_updated_at();

-- The recurring rule, in its own table rather than as nullable columns on
-- events. Folding it in would mean five columns NULL on almost every row
-- and — worse — a starts_at meaning "when this happens" on one row and
-- "when the season begins" on another. That ambiguity is how a query ends
-- up correct for one kind of row and quietly wrong for the other.
create table public.event_series (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  excerpt text not null default '',
  content jsonb not null default '{"type":"doc","content":[]}'::jsonb,
  category_slug text not null
    references public.event_categories on update cascade,
  place text not null default '',
  visibility text not null default 'brouillon'
    check (visibility in ('brouillon', 'membres', 'public')),
  -- ISO-8601 weekday: 1 = lundi … 7 = dimanche. Chosen over Postgres's own
  -- 0 = Sunday because expansion happens in TypeScript against this same
  -- convention, which removes an off-by-one translation at the boundary —
  -- the kind that is invisible until a Sunday series renders on Saturday.
  weekday smallint not null check (weekday between 1 and 7),
  starts_time time not null,
  ends_time time,
  season_start date not null,
  season_end date not null,
  author_id uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint event_series_season_order check (season_end >= season_start),
  constraint event_series_time_order
    check (ends_time is null or ends_time > starts_time)
);

create trigger event_series_touch_updated_at
  before update on public.event_series
  for each row execute function public.touch_updated_at();

-- School holidays and ad-hoc closures. `reason` is shown to admins only.
create table public.event_series_exceptions (
  series_id uuid not null
    references public.event_series on delete cascade,
  cancelled_on date not null,
  reason text,
  primary key (series_id, cancelled_on)
);

-- Grants. RLS filters rows, but PostgREST also requires the classic
-- table-level privilege before it will attempt a query. Kept no wider than
-- the policies below allow.
grant select on public.event_categories, public.events,
                public.event_series, public.event_series_exceptions
  to anon, authenticated, service_role;

grant insert, update, delete on public.events, public.event_series,
                                public.event_series_exceptions
  to authenticated, service_role;

-- event_categories deliberately gets no write grant at all. Revising the
-- list is a dashboard action; no API path reaches it.

-- Belt-and-braces: 0002's `alter default privileges` already covers tables
-- created later in this schema. Repeated explicitly because that default
-- binds only to tables created by the role that set it, and a silent
-- mismatch would restore a privilege RLS cannot see. TRUNCATE in particular
-- is not filtered by RLS.
revoke truncate, references, trigger, maintain
  on public.event_categories, public.events,
     public.event_series, public.event_series_exceptions
  from anon, authenticated;

alter table public.event_categories enable row level security;
alter table public.events enable row level security;
alter table public.event_series enable row level security;
alter table public.event_series_exceptions enable row level security;

create policy "categories are publicly readable"
  on public.event_categories for select using (true);
-- No write policy, on top of no write grant.

-- Policies are OR'd, so the members' policy only needs to name 'membres' —
-- 'public' is already covered by the first policy for every role. A pending
-- or suspended member therefore sees exactly what an anonymous visitor
-- sees, which is the intended behaviour.
create policy "public events are readable by anyone"
  on public.events for select
  using (visibility = 'public');

create policy "approved members read members' events"
  on public.events for select to authenticated
  using (visibility = 'membres' and public.is_approved_member());

-- is_publisher() was modified in 0004 to require status = 'approved', so a
-- suspended admin loses event access without this migration adding anything.
create policy "publishers read every event"
  on public.events for select to authenticated
  using (public.is_publisher());

create policy "publishers write events"
  on public.events for all to authenticated
  using (public.is_publisher())
  with check (public.is_publisher());

create policy "public series are readable by anyone"
  on public.event_series for select
  using (visibility = 'public');

create policy "approved members read members' series"
  on public.event_series for select to authenticated
  using (visibility = 'membres' and public.is_approved_member());

create policy "publishers read every series"
  on public.event_series for select to authenticated
  using (public.is_publisher());

create policy "publishers write series"
  on public.event_series for all to authenticated
  using (public.is_publisher())
  with check (public.is_publisher());

-- No visibility test of its own. A policy expression is evaluated as the
-- caller, so event_series' own RLS applies inside this subquery and an
-- invisible series yields no rows. That is correct *because* of how
-- Postgres evaluates policy subqueries, not because the expression says so
-- — which is why it has a dedicated negative control in the test suite.
--
-- series_id is written fully qualified: unqualified it resolves to the
-- outer table today only because event_series happens to have no column of
-- that name, and adding one later would silently capture the reference and
-- expose every exception row to everyone.
create policy "exceptions follow their series"
  on public.event_series_exceptions for select
  using (exists (
    select 1 from public.event_series s
    where s.id = public.event_series_exceptions.series_id
  ));

create policy "publishers write exceptions"
  on public.event_series_exceptions for all to authenticated
  using (public.is_publisher())
  with check (public.is_publisher());
```

- [ ] **Step 2: Apply it and regenerate types**

```bash
npx supabase db reset
npm run types:db
```

Expected: reset completes through `0009`, and `lib/supabase/types.ts` gains `events`, `event_series`, `event_series_exceptions` and `event_categories`.

- [ ] **Step 3: Add a publisher helper to the RLS helpers**

Append to `tests/rls/helpers.ts`:

```ts
/**
 * Creates an approved author. Publishers are the only writers of events, and
 * 0004 requires status = 'approved' for is_publisher(), so both columns must
 * be set — setting only `role` yields a caller that silently cannot write.
 */
export async function createPublisherClient(): Promise<{
  client: SupabaseClient
  userId: string
}> {
  const { client, userId } = await createMemberClient()
  await serviceClient()
    .from('profiles')
    .update({ role: 'author', status: 'approved', approved_at: new Date().toISOString() })
    .eq('id', userId)
  return { client, userId }
}
```

- [ ] **Step 4: Write the failing RLS suite**

Create `tests/rls/events.test.ts`:

```ts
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
    ])
    .select('id, visibility')

  publicSeriesId = series!.find((s) => s.visibility === 'public')!.id
  membersSeriesId = series!.find((s) => s.visibility === 'membres')!.id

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

      const { data: deleted } = await client
        .from('event_series')
        .delete()
        .eq('id', publicSeriesId)
        .select()
      expect(deleted ?? []).toEqual([])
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
```

- [ ] **Step 5: Run the suite**

Run: `npm test -- tests/rls/events.test.ts`
Expected: PASS, all tests.

- [ ] **Step 6: Negative controls — break each gate, confirm failure, restore**

Perform each of these one at a time. After each edit run `npx supabase db reset` then `npm test -- tests/rls/events.test.ts`, confirm the **named** test fails, then restore the line and move on.

| Change in `0009_events.sql` | Test that must fail |
|---|---|
| `using (visibility = 'public')` → `using (true)` on `events` | "reads public events and neither members-only nor draft ones" |
| Drop `and public.is_approved_member()` from the members' events policy | "a pending member … is refused the members-only event that exists" |
| Replace the exceptions `using (exists (...))` with `using (true)` | "reads exceptions of a visible series and none of an invisible one" |
| Remove `to authenticated` + `using (public.is_publisher())` from "publishers write events", replacing with `using (true)` | "an approved member … cannot write events, series or exceptions" |

Record the four observed failure messages in your report file. **If any of them passes unchanged, the corresponding test is inert and must be rewritten before this task is done.**

- [ ] **Step 7: Full suite and commit**

```bash
npx supabase db reset && npm test && npm run typecheck
git add supabase/migrations/0009_events.sql tests/rls/events.test.ts tests/rls/helpers.ts lib/supabase/types.ts
git commit -m "feat: add events, series and category schema with row-level security"
```

---

## Task 2: `Europe/Paris` time and recurrence expansion

**Files:**
- Create: `lib/paris-time.ts`, `lib/recurrence.ts`
- Test: `tests/unit/paris-time.test.ts`, `tests/unit/recurrence.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks. **Add no dependency** — the project has no date library and this must not introduce one.
- Produces:
  - `parisOffsetMs(instant: Date): number`
  - `parisInstant(year: number, month: number, day: number, hours: number, minutes: number): Date` — month is 1-12
  - `parisParts(instant: Date): { year: number; month: number; day: number; hours: number; minutes: number; weekday: number }` — weekday ISO 1-7
  - `formatParisTime(instant: Date): string` → `'18h00'`
  - `formatParisDate(instant: Date): string` → `'mardi 8 septembre 2026'`
  - `formatParisDayMonth(instant: Date): string` → `'8 septembre'`
  - `expandSeries(series: EventSeries, cancelledOn: readonly string[], from: Date, to: Date): Occurrence[]`
  - types `EventSeries`, `Occurrence` as written below

- [ ] **Step 1: Write the failing paris-time tests**

Create `tests/unit/paris-time.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  formatParisDate,
  formatParisTime,
  parisInstant,
  parisOffsetMs,
  parisParts,
} from '@/lib/paris-time'

const HOUR = 3_600_000

describe('parisOffsetMs', () => {
  it('is +1h in winter', () => {
    expect(parisOffsetMs(new Date('2027-01-15T12:00:00Z'))).toBe(HOUR)
  })

  it('is +2h in summer', () => {
    expect(parisOffsetMs(new Date('2026-07-15T12:00:00Z'))).toBe(2 * HOUR)
  })
})

describe('parisInstant', () => {
  it('maps a winter wall clock to the right instant', () => {
    expect(parisInstant(2027, 1, 15, 18, 0).toISOString()).toBe('2027-01-15T17:00:00.000Z')
  })

  it('maps a summer wall clock to the right instant', () => {
    expect(parisInstant(2026, 7, 15, 18, 0).toISOString()).toBe('2026-07-15T16:00:00.000Z')
  })

  // The spring-forward day is 23 hours long: 02:00–03:00 local does not
  // exist. An 18h00 event that day must still be 18h00.
  it('is correct on the day the clocks go forward', () => {
    expect(parisInstant(2027, 3, 28, 18, 0).toISOString()).toBe('2027-03-28T16:00:00.000Z')
  })

  // The autumn day is 25 hours long: 02:00–03:00 local happens twice.
  it('is correct on the day the clocks go back', () => {
    expect(parisInstant(2026, 10, 25, 18, 0).toISOString()).toBe('2026-10-25T17:00:00.000Z')
  })
})

describe('parisParts', () => {
  it('reports the local wall clock, not UTC', () => {
    expect(parisParts(new Date('2026-07-15T16:00:00Z'))).toEqual({
      year: 2026,
      month: 7,
      day: 15,
      hours: 18,
      minutes: 0,
      weekday: 3,
    })
  })

  it('reports midnight as hour 0, not hour 24', () => {
    // Some ICU builds render hour "24" for midnight under hour12: false.
    expect(parisParts(new Date('2026-07-14T22:00:00Z')).hours).toBe(0)
  })

  it('reports Sunday as ISO weekday 7', () => {
    expect(parisParts(new Date('2026-09-06T12:00:00Z')).weekday).toBe(7)
  })
})

describe('formatting', () => {
  it('formats a time in French club style', () => {
    expect(formatParisTime(new Date('2026-07-15T16:00:00Z'))).toBe('18h00')
  })

  it('formats a full date in French', () => {
    expect(formatParisDate(new Date('2026-07-15T16:00:00Z'))).toBe('mercredi 15 juillet 2026')
  })

  it('formats in Paris time regardless of the process timezone', () => {
    // An instant that is a different calendar day in UTC than in Paris.
    expect(formatParisDate(new Date('2026-07-15T23:30:00Z'))).toBe('jeudi 16 juillet 2026')
  })
})
```

- [ ] **Step 2: Run and confirm failure**

Run: `npm test -- tests/unit/paris-time.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/paris-time"`.

- [ ] **Step 3: Implement `lib/paris-time.ts`**

```ts
/**
 * Everything this project knows about wall-clock time.
 *
 * The club's calendar is always in Europe/Paris — never the viewer's locale.
 * A member checking the agenda from holiday abroad must see the club's time,
 * not their own, and a training session at 18h00 must stay at 18h00 across
 * the March and October clock changes.
 *
 * No date library: the project has none, and Intl does this correctly.
 */

const ZONE = 'Europe/Paris'

const PARTS_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  hour12: false,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
})

const ISO_WEEKDAY: Record<string, number> = {
  Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7,
}

function rawParts(instant: Date) {
  const parts = Object.fromEntries(
    PARTS_FORMAT.formatToParts(instant).map((p) => [p.type, p.value]),
  )
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    // `% 24` because some ICU builds render midnight as hour "24" under
    // hour12: false, which would put every midnight on the wrong day.
    hours: Number(parts.hour) % 24,
    minutes: Number(parts.minute),
    seconds: Number(parts.second),
    weekday: ISO_WEEKDAY[parts.weekday as string],
  }
}

/** Paris's offset from UTC, in milliseconds, at a given instant. */
export function parisOffsetMs(instant: Date): number {
  const p = rawParts(instant)
  const asIfUTC = Date.UTC(p.year, p.month - 1, p.day, p.hours, p.minutes, p.seconds)
  return asIfUTC - instant.getTime()
}

export function parisParts(instant: Date) {
  const { year, month, day, hours, minutes, weekday } = rawParts(instant)
  return { year, month, day, hours, minutes, weekday }
}

/**
 * The instant at which the Paris wall clock reads the given civil time.
 *
 * Two passes: guess by treating the civil time as UTC, read the offset that
 * actually applies at that guess, correct, then re-read. The second read
 * matters only within an hour of a transition, which is exactly where a
 * single pass lands on the wrong side.
 */
export function parisInstant(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
): Date {
  const asIfUTC = Date.UTC(year, month - 1, day, hours, minutes)
  const firstOffset = parisOffsetMs(new Date(asIfUTC))
  const firstGuess = asIfUTC - firstOffset
  const secondOffset = parisOffsetMs(new Date(firstGuess))
  return new Date(secondOffset === firstOffset ? firstGuess : asIfUTC - secondOffset)
}

const TIME_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  timeZone: ZONE,
  hour: '2-digit',
  minute: '2-digit',
})

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  timeZone: ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

const DAY_MONTH_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  timeZone: ZONE,
  day: 'numeric',
  month: 'long',
})

/** "18h00" — how the club writes times. */
export function formatParisTime(instant: Date): string {
  return TIME_FORMAT.format(instant).replace(':', 'h')
}

/** "mercredi 15 juillet 2026" */
export function formatParisDate(instant: Date): string {
  return DATE_FORMAT.format(instant)
}

/** "15 juillet" */
export function formatParisDayMonth(instant: Date): string {
  return DAY_MONTH_FORMAT.format(instant)
}
```

- [ ] **Step 4: Run and confirm it passes**

Run: `npm test -- tests/unit/paris-time.test.ts`
Expected: PASS.

If `formatParisTime` returns a narrow no-break space or `formatParisDate` differs in punctuation from the expectation, fix the **test's expected string** to match Node's ICU output rather than mangling the formatter — but do not weaken an assertion to a substring match.

- [ ] **Step 5: Write the failing recurrence tests**

Create `tests/unit/recurrence.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { expandSeries, type EventSeries } from '@/lib/recurrence'

// Tuesdays, 18h00–20h30, one season.
const TUESDAYS: EventSeries = {
  id: 'series-1',
  title: 'Entraînement adultes',
  categorySlug: 'entrainement',
  categoryLabel: 'Entraînement',
  place: 'Gymnase Joliot-Curie',
  weekday: 2,
  startsTime: '18:00',
  endsTime: '20:30',
  seasonStart: '2026-09-01',
  seasonEnd: '2027-06-30',
}

const iso = (o: { startsAt: Date }) => o.startsAt.toISOString()

describe('expandSeries', () => {
  it('produces one occurrence per matching weekday in the window', () => {
    const out = expandSeries(TUESDAYS, [], new Date('2026-09-01T00:00:00Z'), new Date('2026-09-30T23:59:59Z'))
    // September 2026: Tuesdays fall on the 1st, 8th, 15th, 22nd and 29th.
    expect(out).toHaveLength(5)
    expect(out.map((o) => o.startsAt.getTime())).toEqual(
      [...out.map((o) => o.startsAt.getTime())].sort((a, b) => a - b),
    )
  })

  it('keeps 18h00 local across the October clock change', () => {
    // 25 October 2026 is the change; the Tuesdays either side are the 20th
    // (summer, UTC+2) and the 27th (winter, UTC+1). Naive week-adding keeps
    // the UTC hour and silently moves the local one.
    const out = expandSeries(TUESDAYS, [], new Date('2026-10-19T00:00:00Z'), new Date('2026-10-28T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2026-10-20T16:00:00.000Z', '2026-10-27T17:00:00.000Z'])
  })

  it('keeps 18h00 local across the March clock change', () => {
    // 28 March 2027 is the change; the Tuesdays either side are the 23rd
    // (winter) and the 30th (summer).
    const out = expandSeries(TUESDAYS, [], new Date('2027-03-22T00:00:00Z'), new Date('2027-03-31T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2027-03-23T17:00:00.000Z', '2027-03-30T16:00:00.000Z'])
  })

  it('carries the end time across a clock change too', () => {
    const out = expandSeries(TUESDAYS, [], new Date('2026-10-26T00:00:00Z'), new Date('2026-10-28T23:59:59Z'))
    expect(out[0].endsAt!.toISOString()).toBe('2026-10-27T19:30:00.000Z')
  })

  it('omits cancelled dates', () => {
    const out = expandSeries(TUESDAYS, ['2026-09-15'], new Date('2026-09-01T00:00:00Z'), new Date('2026-09-30T23:59:59Z'))
    expect(out).toHaveLength(4)
    expect(out.map(iso).some((s) => s.startsWith('2026-09-15'))).toBe(false)
  })

  it('honours a cancellation on the first day of the season', () => {
    const out = expandSeries(TUESDAYS, ['2026-09-01'], new Date('2026-09-01T00:00:00Z'), new Date('2026-09-08T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2026-09-08T16:00:00.000Z'])
  })

  it('includes an occurrence falling exactly on the season start', () => {
    // 1 September 2026 is a Tuesday, so the boundary is genuinely exercised.
    const out = expandSeries(TUESDAYS, [], new Date('2026-08-01T00:00:00Z'), new Date('2026-09-02T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2026-09-01T16:00:00.000Z'])
  })

  it('includes an occurrence falling exactly on the season end', () => {
    // 30 June 2027 is a Wednesday, so use a Wednesday series to hit the edge.
    const wednesdays = { ...TUESDAYS, weekday: 3 }
    const out = expandSeries(wednesdays, [], new Date('2027-06-29T00:00:00Z'), new Date('2027-07-31T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2027-06-30T16:00:00.000Z'])
  })

  it('clips to the requested window, not the season', () => {
    const out = expandSeries(TUESDAYS, [], new Date('2026-09-09T00:00:00Z'), new Date('2026-09-16T23:59:59Z'))
    expect(out.map(iso)).toEqual(['2026-09-15T16:00:00.000Z'])
  })

  it('returns nothing for a window outside the season', () => {
    expect(expandSeries(TUESDAYS, [], new Date('2027-08-01T00:00:00Z'), new Date('2027-08-31T23:59:59Z'))).toEqual([])
  })

  it('returns nothing for a window containing no instance of the weekday', () => {
    // 2 to 7 September 2026 is Wednesday to Monday — no Tuesday.
    expect(expandSeries(TUESDAYS, [], new Date('2026-09-02T00:00:00Z'), new Date('2026-09-07T23:59:59Z'))).toEqual([])
  })

  it('leaves endsAt null when the series has no end time', () => {
    const open = { ...TUESDAYS, endsTime: null }
    const out = expandSeries(open, [], new Date('2026-09-01T00:00:00Z'), new Date('2026-09-02T23:59:59Z'))
    expect(out[0].endsAt).toBeNull()
  })
})
```

- [ ] **Step 6: Run and confirm failure**

Run: `npm test -- tests/unit/recurrence.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/recurrence"`.

- [ ] **Step 7: Implement `lib/recurrence.ts`**

```ts
import { parisInstant } from '@/lib/paris-time'

/**
 * A recurring rule, as the calendar needs it.
 *
 * Note what is absent: `visibility`. This type is the contract that keeps
 * expansion out of the access-control story — RLS decides which series rows
 * the caller receives, and this function only decides how a row the caller
 * may already see is drawn on a grid. A visibility field here would make it
 * possible to write a filter that looks like security and is not.
 */
export type EventSeries = {
  id: string
  title: string
  categorySlug: string
  categoryLabel: string
  place: string
  /** ISO-8601: 1 = lundi … 7 = dimanche. */
  weekday: number
  /** 'HH:MM' or 'HH:MM:SS' as Postgres returns a `time`. */
  startsTime: string
  endsTime: string | null
  /** 'YYYY-MM-DD' */
  seasonStart: string
  seasonEnd: string
}

export type Occurrence = {
  seriesId: string
  title: string
  categorySlug: string
  categoryLabel: string
  place: string
  startsAt: Date
  endsAt: Date | null
}

type CivilDate = { year: number; month: number; day: number }

function parseDate(value: string): CivilDate {
  const [year, month, day] = value.split('-').map(Number)
  return { year, month, day }
}

function parseTime(value: string): { hours: number; minutes: number } {
  const [hours, minutes] = value.split(':').map(Number)
  return { hours, minutes }
}

function toKey({ year, month, day }: CivilDate): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * Civil-date arithmetic done in UTC on purpose.
 *
 * UTC has no daylight saving, so stepping a day here can never gain or lose
 * an hour. The wall-clock time is attached afterwards, per date, by
 * parisInstant. Stepping the *instant* instead — adding 7 × 24h to a
 * timestamp — is the bug this whole module exists to avoid: it drifts by an
 * hour at each clock change, in the direction where the calendar still looks
 * plausible and every time on it is wrong.
 */
function addDays(date: CivilDate, days: number): CivilDate {
  const stepped = new Date(Date.UTC(date.year, date.month - 1, date.day + days))
  return {
    year: stepped.getUTCFullYear(),
    month: stepped.getUTCMonth() + 1,
    day: stepped.getUTCDate(),
  }
}

/** ISO weekday (1 = Monday) of a civil date. */
function isoWeekday(date: CivilDate): number {
  const day = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()
  return day === 0 ? 7 : day
}

function compare(a: CivilDate, b: CivilDate): number {
  return (
    Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day)
  )
}

/**
 * Expand a rule into dated occurrences overlapping [from, to].
 *
 * Season boundaries are inclusive at both ends. Pure: same arguments, same
 * result, no clock read, no database.
 */
export function expandSeries(
  series: EventSeries,
  cancelledOn: readonly string[],
  from: Date,
  to: Date,
): Occurrence[] {
  const seasonStart = parseDate(series.seasonStart)
  const seasonEnd = parseDate(series.seasonEnd)
  const starts = parseTime(series.startsTime)
  const ends = series.endsTime ? parseTime(series.endsTime) : null
  const cancelled = new Set(cancelledOn)

  // Walk from the first matching weekday on or after the season start.
  let cursor = seasonStart
  const offset = (series.weekday - isoWeekday(cursor) + 7) % 7
  if (offset > 0) cursor = addDays(cursor, offset)

  const occurrences: Occurrence[] = []

  while (compare(cursor, seasonEnd) <= 0) {
    if (!cancelled.has(toKey(cursor))) {
      const startsAt = parisInstant(cursor.year, cursor.month, cursor.day, starts.hours, starts.minutes)

      // Half-open [from, to), matching the `.gte(...).lt(...)` the events
      // query uses. Closed at both ends here and half-open there would
      // double-count anything starting at exactly midnight on the first of
      // the following month, in the grid view only.
      if (startsAt >= from && startsAt < to) {
        occurrences.push({
          seriesId: series.id,
          title: series.title,
          categorySlug: series.categorySlug,
          categoryLabel: series.categoryLabel,
          place: series.place,
          startsAt,
          endsAt: ends
            ? parisInstant(cursor.year, cursor.month, cursor.day, ends.hours, ends.minutes)
            : null,
        })
      }
    }
    cursor = addDays(cursor, 7)
  }

  return occurrences
}
```

- [ ] **Step 8: Run and confirm it passes**

Run: `npm test -- tests/unit/recurrence.test.ts`
Expected: PASS, all 12 tests.

- [ ] **Step 9: Negative control on the DST tests**

Replace the body of the `while` loop's date step with instant arithmetic — change `cursor = addDays(cursor, 7)` to keep a `Date` and add `7 * 86_400_000` milliseconds — and confirm **"keeps 18h00 local across the October clock change"** fails. Restore.

Record the observed failure in your report file. If it passes, the DST test is not testing DST.

- [ ] **Step 10: Commit**

```bash
npm test && npm run typecheck && npm run lint
git add lib/paris-time.ts lib/recurrence.ts tests/unit/paris-time.test.ts tests/unit/recurrence.test.ts
git commit -m "feat: add Europe/Paris time handling and DST-safe series expansion"
```

---

## Task 3: Agenda helpers and the data layer

**Files:**
- Create: `lib/agenda-params.ts`, `lib/month-grid.ts`, `lib/events.ts`
- Test: `tests/unit/agenda-params.test.ts`, `tests/unit/month-grid.test.ts`

**Interfaces:**
- Consumes: `parisParts`, `parisInstant` from `lib/paris-time.ts`; `expandSeries`, `EventSeries`, `Occurrence` from `lib/recurrence.ts`; `createServerClient` from `lib/supabase/server`; `TipTapDoc` from `lib/tiptap/render`.
- Produces:
  - `parseView(raw): 'liste' | 'grille'`
  - `parseMonth(raw, now: Date): { year: number; month: number }`
  - `monthParam(year, month): string`
  - `shiftMonth(year, month, delta): { year: number; month: number }`
  - `monthBounds(year, month): { from: Date; to: Date }`
  - `monthLabel(year, month): string`
  - `buildMonthGrid(year, month): { key: string; day: number; inMonth: boolean }[][]`
  - `listAgenda(from, to, scope: 'public' | 'membre'): Promise<{ entries: AgendaEntry[]; unavailable: boolean }>`
  - `getEvent(slug): Promise<EventDetail | null>`
  - `listUpcomingPublicEvents(limit): Promise<{ events: AgendaEntry[]; unavailable: boolean }>`
  - types `AgendaEntry`, `EventDetail`

- [ ] **Step 1: Write the failing helper tests**

Create `tests/unit/agenda-params.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  monthBounds,
  monthLabel,
  monthParam,
  parseMonth,
  parseView,
  shiftMonth,
} from '@/lib/agenda-params'

const NOW = new Date('2026-09-15T12:00:00Z')

describe('parseView', () => {
  it('reads the grid', () => expect(parseView('grille')).toBe('grille'))
  it('reads the list', () => expect(parseView('liste')).toBe('liste'))
  it('defaults to the list when absent', () => expect(parseView(undefined)).toBe('liste'))
  it('defaults to the list when unrecognised', () => expect(parseView('mosaique')).toBe('liste'))
  it('defaults to the list when repeated in the query string', () =>
    expect(parseView(['grille', 'liste'])).toBe('liste'))
})

describe('parseMonth', () => {
  it('reads a valid month', () => expect(parseMonth('2026-11', NOW)).toEqual({ year: 2026, month: 11 }))
  it('falls back to the current Paris month when absent', () =>
    expect(parseMonth(undefined, NOW)).toEqual({ year: 2026, month: 9 }))

  // A URL parameter is user input. A calendar that 500s on a typo is worse
  // than one that shows today.
  it.each(['', 'septembre', '2026-13', '2026-00', '2026-1', '20261-01', '2026-01-05', '-1'])(
    'falls back to the current month for %o',
    (raw) => expect(parseMonth(raw, NOW)).toEqual({ year: 2026, month: 9 }),
  )

  it('uses the Paris month, not the UTC one, at a boundary', () => {
    // 23:30 UTC on 30 September is 01:30 on 1 October in Paris.
    expect(parseMonth(undefined, new Date('2026-09-30T23:30:00Z'))).toEqual({ year: 2026, month: 10 })
  })
})

describe('monthParam and shiftMonth', () => {
  it('formats a month', () => expect(monthParam(2026, 9)).toBe('2026-09'))
  it('steps forward across a year', () => expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 }))
  it('steps back across a year', () => expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 }))
  it('round-trips through parseMonth', () =>
    expect(parseMonth(monthParam(2027, 3), NOW)).toEqual({ year: 2027, month: 3 }))
})

describe('monthBounds', () => {
  it('spans the whole month in Paris time', () => {
    const { from, to } = monthBounds(2026, 9)
    expect(from.toISOString()).toBe('2026-08-31T22:00:00.000Z') // 1 Sept 00:00 CEST
    expect(to.toISOString()).toBe('2026-09-30T22:00:00.000Z') // 1 Oct 00:00 CEST
  })

  it('is correct for a month containing a clock change', () => {
    const { from, to } = monthBounds(2026, 10)
    expect(from.toISOString()).toBe('2026-09-30T22:00:00.000Z') // CEST
    expect(to.toISOString()).toBe('2026-10-31T23:00:00.000Z') // CET
  })
})

describe('monthLabel', () => {
  it('names the month in French', () => expect(monthLabel(2026, 9)).toBe('septembre 2026'))
})
```

Create `tests/unit/month-grid.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { buildMonthGrid } from '@/lib/month-grid'

describe('buildMonthGrid', () => {
  it('starts every week on Monday', () => {
    // 1 September 2026 is a Tuesday, so the first cell is Monday 31 August.
    const grid = buildMonthGrid(2026, 9)
    expect(grid[0][0]).toEqual({ key: '2026-08-31', day: 31, inMonth: false })
    expect(grid[0][1]).toEqual({ key: '2026-09-01', day: 1, inMonth: true })
  })

  it('gives every week exactly seven days', () => {
    for (const week of buildMonthGrid(2026, 9)) expect(week).toHaveLength(7)
  })

  it('covers the whole month', () => {
    const days = buildMonthGrid(2026, 9).flat().filter((d) => d.inMonth)
    expect(days).toHaveLength(30)
    expect(days[0].day).toBe(1)
    expect(days[29].day).toBe(30)
  })

  it('handles a month starting on a Monday without a leading blank week', () => {
    // 1 June 2026 is a Monday.
    const grid = buildMonthGrid(2026, 6)
    expect(grid[0][0]).toEqual({ key: '2026-06-01', day: 1, inMonth: true })
  })

  it('handles February in a leap year', () => {
    const days = buildMonthGrid(2028, 2).flat().filter((d) => d.inMonth)
    expect(days).toHaveLength(29)
  })

  it('produces unique keys', () => {
    const keys = buildMonthGrid(2026, 9).flat().map((d) => d.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
```

- [ ] **Step 2: Run and confirm failure**

Run: `npm test -- tests/unit/agenda-params.test.ts tests/unit/month-grid.test.ts`
Expected: FAIL — both imports unresolved.

- [ ] **Step 3: Implement `lib/agenda-params.ts`**

```ts
import { parisInstant, parisParts } from '@/lib/paris-time'

export type AgendaView = 'liste' | 'grille'

/** Next gives a repeated query parameter as an array; treat that as invalid. */
type RawParam = string | string[] | undefined

export function parseView(raw: RawParam): AgendaView {
  return raw === 'grille' ? 'grille' : 'liste'
}

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/

/**
 * A URL parameter is user input, so anything unparseable falls back to the
 * current month rather than throwing. A calendar that 500s on a typo is
 * worse than one that shows today.
 */
export function parseMonth(raw: RawParam, now: Date): { year: number; month: number } {
  if (typeof raw === 'string') {
    const match = MONTH_PATTERN.exec(raw)
    if (match) {
      const year = Number(match[1])
      const month = Number(match[2])
      if (month >= 1 && month <= 12) return { year, month }
    }
  }
  const here = parisParts(now)
  return { year: here.year, month: here.month }
}

export function monthParam(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`
}

export function shiftMonth(year: number, month: number, delta: number) {
  const zeroBased = month - 1 + delta
  return {
    year: year + Math.floor(zeroBased / 12),
    month: ((zeroBased % 12) + 12) % 12 + 1,
  }
}

/**
 * The half-open instant range covering a Paris month: midnight on the first
 * to midnight on the first of the next month. Built with parisInstant so a
 * month containing a clock change gets the right length.
 */
export function monthBounds(year: number, month: number): { from: Date; to: Date } {
  const next = shiftMonth(year, month, 1)
  return {
    from: parisInstant(year, month, 1, 0, 0),
    to: parisInstant(next.year, next.month, 1, 0, 0),
  }
}

const MONTH_LABEL = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  month: 'long',
  year: 'numeric',
})

export function monthLabel(year: number, month: number): string {
  return MONTH_LABEL.format(parisInstant(year, month, 15, 12, 0))
}
```

- [ ] **Step 4: Implement `lib/month-grid.ts`**

```ts
export type GridDay = {
  /** 'YYYY-MM-DD' in Paris civil terms — also the React key. */
  key: string
  day: number
  inMonth: boolean
}

/**
 * The month as weeks of seven days, Monday first, padded with the
 * neighbouring months' days so every week is full.
 *
 * All arithmetic is in UTC: these are civil dates with no time attached, so
 * daylight saving cannot apply, and doing it in local time would make the
 * grid depend on the server's timezone.
 */
export function buildMonthGrid(year: number, month: number): GridDay[][] {
  const first = new Date(Date.UTC(year, month - 1, 1))
  const isoWeekday = first.getUTCDay() === 0 ? 7 : first.getUTCDay()

  const cursor = new Date(Date.UTC(year, month - 1, 1 - (isoWeekday - 1)))
  const weeks: GridDay[][] = []

  do {
    const week: GridDay[] = []
    for (let i = 0; i < 7; i += 1) {
      week.push({
        key: cursor.toISOString().slice(0, 10),
        day: cursor.getUTCDate(),
        inMonth: cursor.getUTCMonth() === month - 1 && cursor.getUTCFullYear() === year,
      })
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
    weeks.push(week)
  } while (cursor.getUTCMonth() === month - 1 && cursor.getUTCFullYear() === year)

  return weeks
}
```

- [ ] **Step 5: Run and confirm both pass**

Run: `npm test -- tests/unit/agenda-params.test.ts tests/unit/month-grid.test.ts`
Expected: PASS.

- [ ] **Step 6: Implement `lib/events.ts`**

```ts
import { cache } from 'react'
import { createServerClient } from '@/lib/supabase/server'
import { expandSeries, type EventSeries } from '@/lib/recurrence'
import type { TipTapDoc } from '@/lib/tiptap/render'

/** A single thing to draw on the agenda: a real event, or one occurrence of a rule. */
export type AgendaEntry = {
  kind: 'event' | 'occurrence'
  id: string
  /** null for an occurrence — a single training session is not linkable. */
  slug: string | null
  title: string
  categorySlug: string
  categoryLabel: string
  place: string
  startsAt: Date
  endsAt: Date | null
  allDay: boolean
}

export type EventDetail = {
  id: string
  slug: string
  title: string
  excerpt: string
  content: TipTapDoc
  categoryLabel: string
  place: string
  startsAt: Date
  endsAt: Date | null
  allDay: boolean
}

const EVENT_COLUMNS =
  'id, slug, title, excerpt, place, starts_at, ends_at, all_day, category_slug, event_categories(label)'

const SERIES_COLUMNS =
  'id, title, place, weekday, starts_time, ends_time, season_start, season_end, category_slug, event_categories(label)'

/**
 * Which rungs of the ladder a surface asks for.
 *
 * This is narrowing, not access control. RLS is the ceiling and remains the
 * only thing that decides what the database will hand over; this only says
 * which of the permitted rows a given page wants to draw, so that the public
 * agenda shows the same thing to a signed-in member as to a stranger.
 * Widening this can never reveal a row RLS forbids.
 */
type Scope = 'public' | 'membre'

const VISIBILITIES: Record<Scope, string[]> = {
  public: ['public'],
  membre: ['public', 'membres'],
}

const labelOf = (row: { event_categories: unknown }) =>
  (row.event_categories as { label: string } | null)?.label ?? ''

export async function listAgenda(
  from: Date,
  to: Date,
  scope: Scope,
): Promise<{ entries: AgendaEntry[]; unavailable: boolean }> {
  const supabase = await createServerClient()
  const visibilities = VISIBILITIES[scope]

  const [eventsResult, seriesResult] = await Promise.all([
    supabase
      .from('events')
      .select(EVENT_COLUMNS)
      .in('visibility', visibilities)
      .gte('starts_at', from.toISOString())
      .lt('starts_at', to.toISOString())
      .order('starts_at'),
    supabase
      .from('event_series')
      .select(`${SERIES_COLUMNS}, event_series_exceptions(cancelled_on)`)
      .in('visibility', visibilities)
      .lte('season_start', to.toISOString().slice(0, 10))
      .gte('season_end', from.toISOString().slice(0, 10)),
  ])

  if (eventsResult.error || seriesResult.error) {
    // Per spec §9: a database outage must not take the page down, and must
    // be distinguishable from a genuinely empty month.
    console.error('listAgenda: query failed', eventsResult.error ?? seriesResult.error)
    return { entries: [], unavailable: true }
  }

  const entries: AgendaEntry[] = (eventsResult.data ?? []).map((row) => ({
    kind: 'event',
    id: row.id,
    slug: row.slug,
    title: row.title,
    categorySlug: row.category_slug,
    categoryLabel: labelOf(row),
    place: row.place,
    startsAt: new Date(row.starts_at),
    endsAt: row.ends_at ? new Date(row.ends_at) : null,
    allDay: row.all_day,
  }))

  for (const row of seriesResult.data ?? []) {
    const series: EventSeries = {
      id: row.id,
      title: row.title,
      categorySlug: row.category_slug,
      categoryLabel: labelOf(row),
      place: row.place,
      weekday: row.weekday,
      startsTime: row.starts_time,
      endsTime: row.ends_time,
      seasonStart: row.season_start,
      seasonEnd: row.season_end,
    }
    const cancelled = (
      (row.event_series_exceptions as { cancelled_on: string }[] | null) ?? []
    ).map((e) => e.cancelled_on)

    for (const occurrence of expandSeries(series, cancelled, from, to)) {
      entries.push({
        kind: 'occurrence',
        id: `${occurrence.seriesId}-${occurrence.startsAt.toISOString()}`,
        slug: null,
        title: occurrence.title,
        categorySlug: occurrence.categorySlug,
        categoryLabel: occurrence.categoryLabel,
        place: occurrence.place,
        startsAt: occurrence.startsAt,
        endsAt: occurrence.endsAt,
        allDay: false,
      })
    }
  }

  entries.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
  return { entries, unavailable: false }
}

/**
 * The detail page's read. No visibility filter at all: this is the one
 * surface whose answer depends on who is asking, so RLS alone decides, and
 * a caller who may not see the event gets null and therefore a 404.
 *
 * cache() because generateMetadata and the page component both call this
 * with the same slug during one request.
 */
export const getEvent = cache(async (slug: string): Promise<EventDetail | null> => {
  const supabase = await createServerClient()

  const { data, error } = await supabase
    .from('events')
    .select(`${EVENT_COLUMNS}, content`)
    .eq('slug', slug)
    .maybeSingle()

  if (error) {
    // Distinct from "no such event": a query failure must not 404 an outage.
    console.error(`getEvent: query failed for slug "${slug}"`, error)
    throw new Error('Impossible de charger cet événement.')
  }

  if (!data) return null

  return {
    id: data.id,
    slug: data.slug,
    title: data.title,
    excerpt: data.excerpt,
    content: data.content as unknown as TipTapDoc,
    categoryLabel: labelOf(data),
    place: data.place,
    startsAt: new Date(data.starts_at),
    endsAt: data.ends_at ? new Date(data.ends_at) : null,
    allDay: data.all_day,
  }
})

/**
 * The homepage's read: the next few one-off public events.
 *
 * Series occurrences are deliberately excluded. Training would fill this
 * every week, and the homepage announces what is different about this month,
 * not the weekly routine.
 */
export async function listUpcomingPublicEvents(
  limit = 3,
): Promise<{ events: AgendaEntry[]; unavailable: boolean }> {
  const supabase = await createServerClient()

  const { data, error } = await supabase
    .from('events')
    .select(EVENT_COLUMNS)
    .eq('visibility', 'public')
    .gte('starts_at', new Date().toISOString())
    .order('starts_at')
    .limit(limit)

  if (error) {
    console.error('listUpcomingPublicEvents: query failed', error)
    return { events: [], unavailable: true }
  }

  return {
    events: (data ?? []).map((row) => ({
      kind: 'event' as const,
      id: row.id,
      slug: row.slug,
      title: row.title,
      categorySlug: row.category_slug,
      categoryLabel: labelOf(row),
      place: row.place,
      startsAt: new Date(row.starts_at),
      endsAt: row.ends_at ? new Date(row.ends_at) : null,
      allDay: row.all_day,
    })),
    unavailable: false,
  }
}
```

- [ ] **Step 7: Typecheck and commit**

```bash
npm test && npm run typecheck && npm run lint
git add lib/agenda-params.ts lib/month-grid.ts lib/events.ts tests/unit/agenda-params.test.ts tests/unit/month-grid.test.ts
git commit -m "feat: add agenda URL parsing, month grid maths and the events data layer"
```

---

## Task 4: The calendar components

**Files:**
- Create: `components/agenda/Agenda.tsx`, `components/agenda/EventList.tsx`, `components/agenda/MonthGrid.tsx`
- Test: `tests/unit/agenda-components.test.tsx`

**Interfaces:**
- Consumes: `AgendaEntry` from `lib/events.ts`; `buildMonthGrid` from `lib/month-grid.ts`; `monthParam`, `shiftMonth`, `monthLabel`, `type AgendaView` from `lib/agenda-params.ts`; `formatParisTime`, `formatParisDate`, `formatParisDayMonth`, `parisParts` from `lib/paris-time.ts`.
- Produces: `<Agenda entries view year month basePath />` — the single component both agenda routes render.

Follow the existing class conventions in `components/news/NewsCard.tsx` and `components/ui/SectionHeading.tsx`. Colour tokens in use: `text-foret`, `text-secondaire`, `border-foret/20`, `bg-parchemin-2`, `hover:border-laiton`, and the `label-caps` utility. **Do not introduce Tailwind arbitrary values** — the project has a named-token rule with only two surviving exceptions.

- [ ] **Step 1: Write the failing component tests**

Create `tests/unit/agenda-components.test.tsx`:

```tsx
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Agenda } from '@/components/agenda/Agenda'
import type { AgendaEntry } from '@/lib/events'

const concours: AgendaEntry = {
  kind: 'event',
  id: 'e1',
  slug: 'concours-en-salle-2026',
  title: 'Concours en salle',
  categorySlug: 'concours',
  categoryLabel: 'Concours',
  place: 'Gymnase Joliot-Curie',
  startsAt: new Date('2026-09-12T08:00:00Z'),
  endsAt: new Date('2026-09-12T16:00:00Z'),
  allDay: false,
}

const training: AgendaEntry = {
  kind: 'occurrence',
  id: 'series-1-2026-09-15',
  slug: null,
  title: 'Entraînement adultes',
  categorySlug: 'entrainement',
  categoryLabel: 'Entraînement',
  place: 'Gymnase Joliot-Curie',
  startsAt: new Date('2026-09-15T16:00:00Z'),
  endsAt: new Date('2026-09-15T18:30:00Z'),
  allDay: false,
}

const allDay: AgendaEntry = {
  ...concours,
  id: 'e2',
  slug: 'saint-sebastien-2027',
  title: 'Saint Sébastien',
  categoryLabel: 'Tradition',
  categorySlug: 'tradition',
  allDay: true,
  endsAt: null,
}

const render = (props: Partial<Parameters<typeof Agenda>[0]> = {}) =>
  renderToStaticMarkup(
    <Agenda
      entries={[concours, training]}
      view="liste"
      year={2026}
      month={9}
      basePath="/agenda"
      {...props}
    />,
  )

describe('Agenda, list view', () => {
  it('shows an event and links to its detail page', () => {
    const html = render()
    expect(html).toContain('Concours en salle')
    expect(html).toContain('/agenda/concours-en-salle-2026')
  })

  it('shows a training occurrence without a link', () => {
    // A single training session is not a linkable thing; rendering one as a
    // link would 404.
    const html = render({ entries: [training] })
    expect(html).toContain('Entraînement adultes')
    expect(html).not.toContain('<a')
  })

  it('renders times in Paris, not UTC', () => {
    // 08:00Z in September is 10h00 in Paris. A component formatting in the
    // process timezone would print 08h00 in CI and 10h00 locally.
    expect(render()).toContain('10h00')
  })

  it('omits the time for an all-day event', () => {
    const html = render({ entries: [allDay] })
    expect(html).toContain('Saint Sébastien')
    expect(html).not.toContain('h00')
  })

  it('shows the category label, never the slug', () => {
    const html = render()
    expect(html).toContain('Concours')
    expect(html).not.toContain('vie_de_la_compagnie')
    expect(html).not.toContain('entrainement')
  })

  it('says so when the month is empty', () => {
    expect(render({ entries: [] })).toContain('Aucun événement')
  })
})

describe('Agenda, month grid', () => {
  it('renders a table captioned with the month', () => {
    const html = render({ view: 'grille' })
    expect(html).toContain('<table')
    expect(html).toContain('septembre 2026')
  })

  it('places an entry in its own day cell', () => {
    const html = render({ view: 'grille' })
    expect(html).toContain('Concours en salle')
    expect(html).toContain('Entraînement adultes')
  })

  it('offers navigation to the neighbouring months', () => {
    const html = render({ view: 'grille' })
    expect(html).toContain('mois=2026-08')
    expect(html).toContain('mois=2026-10')
  })

  it('keeps the current view when navigating months', () => {
    expect(render({ view: 'grille' })).toContain('vue=grille')
  })
})

describe('Agenda, toolbar', () => {
  it('links to the other view against the given base path', () => {
    const html = render({ basePath: '/espace-membres/agenda' })
    expect(html).toContain('/espace-membres/agenda?')
    expect(html).not.toContain('"/agenda?')
  })
})
```

- [ ] **Step 2: Run and confirm failure**

Run: `npm test -- tests/unit/agenda-components.test.tsx`
Expected: FAIL — `Failed to resolve import "@/components/agenda/Agenda"`.

- [ ] **Step 3: Implement `components/agenda/EventList.tsx`**

```tsx
import Link from 'next/link'
import type { AgendaEntry } from '@/lib/events'
import { formatParisDate, formatParisTime } from '@/lib/paris-time'

function EntryTime({ entry }: { entry: AgendaEntry }) {
  if (entry.allDay) return null
  return (
    <span className="text-sm text-secondaire">
      {formatParisTime(entry.startsAt)}
      {entry.endsAt ? ` – ${formatParisTime(entry.endsAt)}` : ''}
    </span>
  )
}

function EntryBody({ entry }: { entry: AgendaEntry }) {
  return (
    <>
      <span className="label-caps block text-secondaire">{entry.categoryLabel}</span>
      <span className="mt-1 block text-foret">{entry.title}</span>
      <span className="mt-1 block text-sm text-secondaire">
        {formatParisDate(entry.startsAt)} <EntryTime entry={entry} />
        {entry.place ? ` — ${entry.place}` : ''}
      </span>
    </>
  )
}

export function EventList({ entries }: { entries: AgendaEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-secondaire">Aucun événement ce mois-ci.</p>
  }

  return (
    <ul className="flex flex-col gap-4">
      {entries.map((entry) => (
        <li key={entry.id} className="rounded-sm border border-foret/20 p-5">
          {/* An occurrence has no slug: a single training session is not a
              linkable thing, and rendering one as a link would 404. */}
          {entry.slug ? (
            <Link href={`/agenda/${entry.slug}`} className="block hover:text-laiton">
              <EntryBody entry={entry} />
            </Link>
          ) : (
            <EntryBody entry={entry} />
          )}
        </li>
      ))}
    </ul>
  )
}
```

- [ ] **Step 4: Implement `components/agenda/MonthGrid.tsx`**

```tsx
import Link from 'next/link'
import type { AgendaEntry } from '@/lib/events'
import { buildMonthGrid } from '@/lib/month-grid'
import { monthLabel } from '@/lib/agenda-params'
import { formatParisTime, parisParts } from '@/lib/paris-time'

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']

/** 'YYYY-MM-DD' of an instant in Paris — the key buildMonthGrid produces. */
function parisDayKey(instant: Date): string {
  const { year, month, day } = parisParts(instant)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function MonthGrid({
  entries,
  year,
  month,
}: {
  entries: AgendaEntry[]
  year: number
  month: number
}) {
  const byDay = new Map<string, AgendaEntry[]>()
  for (const entry of entries) {
    const key = parisDayKey(entry.startsAt)
    byDay.set(key, [...(byDay.get(key) ?? []), entry])
  }

  return (
    // A plain table: the month grid is tabular data, and marked up as one it
    // is announced correctly by a screen reader without a keyboard
    // navigation layer to build. The wrapper scrolls rather than letting the
    // page scroll sideways on a phone.
    <div className="overflow-x-auto">
      <table className="w-full table-fixed border-collapse text-sm">
        <caption className="label-caps mb-3 text-left text-foret">
          {monthLabel(year, month)}
        </caption>
        <thead>
          <tr>
            {WEEKDAYS.map((day) => (
              <th key={day} scope="col" className="border border-foret/15 p-2 text-secondaire">
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {buildMonthGrid(year, month).map((week) => (
            <tr key={week[0].key}>
              {week.map((cell) => (
                <td
                  key={cell.key}
                  className={`h-24 border border-foret/15 p-1 align-top ${
                    cell.inMonth ? '' : 'bg-parchemin-2 text-secondaire'
                  }`}
                >
                  <span className="block text-secondaire">{cell.day}</span>
                  {(byDay.get(cell.key) ?? []).map((entry) => (
                    <span key={entry.id} className="mt-1 block text-foret">
                      {entry.slug ? (
                        <Link href={`/agenda/${entry.slug}`} className="hover:text-laiton">
                          {entry.title}
                        </Link>
                      ) : (
                        entry.title
                      )}
                      {!entry.allDay && (
                        <span className="block text-secondaire">
                          {formatParisTime(entry.startsAt)}
                        </span>
                      )}
                    </span>
                  ))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
```

- [ ] **Step 5: Implement `components/agenda/Agenda.tsx`**

```tsx
import Link from 'next/link'
import type { AgendaEntry } from '@/lib/events'
import { monthLabel, monthParam, shiftMonth, type AgendaView } from '@/lib/agenda-params'
import { EventList } from './EventList'
import { MonthGrid } from './MonthGrid'

/**
 * Both agenda routes render this. It receives entries already narrowed and
 * sorted by lib/events.ts and performs no filtering of its own — a component
 * that decided what to show would be a second, weaker copy of a rule that
 * belongs in the database.
 *
 * `basePath` is what makes one component serve two routes: every link it
 * builds is relative to the page it is on, so the members' agenda never
 * sends a member to the public one and loses half the calendar.
 */
export function Agenda({
  entries,
  view,
  year,
  month,
  basePath,
}: {
  entries: AgendaEntry[]
  view: AgendaView
  year: number
  month: number
  basePath: string
}) {
  const previous = shiftMonth(year, month, -1)
  const next = shiftMonth(year, month, 1)
  const href = (params: { vue?: AgendaView; mois?: string }) =>
    `${basePath}?vue=${params.vue ?? view}&mois=${params.mois ?? monthParam(year, month)}`

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Link href={href({ mois: monthParam(previous.year, previous.month) })} className="label-caps text-foret">
          ← {monthLabel(previous.year, previous.month)}
        </Link>
        <Link href={href({ mois: monthParam(next.year, next.month) })} className="label-caps text-foret">
          {monthLabel(next.year, next.month)} →
        </Link>
        <Link
          href={href({ vue: view === 'grille' ? 'liste' : 'grille' })}
          className="label-caps ml-auto text-foret"
        >
          {view === 'grille' ? 'Voir en liste' : 'Voir en grille'}
        </Link>
      </div>

      {view === 'grille' ? (
        <MonthGrid entries={entries} year={year} month={month} />
      ) : (
        <EventList entries={entries} />
      )}
    </>
  )
}
```

- [ ] **Step 6: Run and confirm it passes**

Run: `npm test -- tests/unit/agenda-components.test.tsx`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
npm test && npm run typecheck && npm run lint
git add components/agenda tests/unit/agenda-components.test.tsx
git commit -m "feat: add the agenda list and month grid components"
```

---

## Task 5: The public and members' agenda routes

**Files:**
- Create: `app/(public)/agenda/page.tsx`, `app/(public)/agenda/[slug]/page.tsx`, `app/(public)/espace-membres/agenda/page.tsx`
- Modify: `lib/nav.ts`, `app/(public)/espace-membres/page.tsx`
- Test: `tests/e2e/agenda.spec.ts`, `tests/unit/nav.test.ts`

**Interfaces:**
- Consumes: `listAgenda`, `getEvent` from `lib/events.ts`; `parseView`, `parseMonth`, `monthBounds` from `lib/agenda-params.ts`; `Agenda` from `components/agenda/Agenda`; `renderTipTap` from `lib/tiptap/render` (check its exported name before use); `formatParisDate`, `formatParisTime` from `lib/paris-time.ts`.
- Produces: routes `/agenda`, `/agenda/<slug>`, `/espace-membres/agenda`.

**Read `node_modules/next/dist/docs/` on route params before writing these.** In this version both `params` and `searchParams` are Promises and must be awaited.

- [ ] **Step 1: Add the nav entry and its test**

Add to `NAV_ITEMS` in `lib/nav.ts`, after `Actualités`:

```ts
  { label: 'Agenda', href: '/agenda' },
```

Add to `tests/unit/nav.test.ts`:

```ts
it('offers the agenda', () => {
  expect(NAV_ITEMS.map((item) => item.href)).toContain('/agenda')
})

it('does not mark the agenda active on a similarly named path', () => {
  expect(isActive('/agenda-des-clubs', '/agenda')).toBe(false)
  expect(isActive('/agenda/concours-en-salle-2026', '/agenda')).toBe(true)
})
```

- [ ] **Step 2: Implement the public agenda page**

Create `app/(public)/agenda/page.tsx`:

```tsx
import { Agenda } from '@/components/agenda/Agenda'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { monthBounds, parseMonth, parseView } from '@/lib/agenda-params'
import { listAgenda } from '@/lib/events'

export const metadata = {
  title: 'Agenda',
  description: "Les concours, entraînements et rendez-vous de la Compagnie d'Arc de Fontenay-sous-Bois.",
}

export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string | string[]; mois?: string | string[] }>
}) {
  const params = await searchParams
  const view = parseView(params.vue)
  const { year, month } = parseMonth(params.mois, new Date())
  const { from, to } = monthBounds(year, month)

  // 'public' rather than the caller's own permissions: this route's audience
  // is fixed by its path, so a signed-in member sees here exactly what a
  // visitor sees. Narrowing only — RLS is still the ceiling.
  const { entries, unavailable } = await listAgenda(from, to, 'public')

  return (
    <section className="mb-20">
      <SectionHeading kicker="Vie de la compagnie" title="Agenda" />
      {unavailable ? (
        <p className="text-secondaire">L&apos;agenda est momentanément indisponible.</p>
      ) : (
        <Agenda entries={entries} view={view} year={year} month={month} basePath="/agenda" />
      )}
    </section>
  )
}
```

- [ ] **Step 3: Implement the detail page**

Create `app/(public)/agenda/[slug]/page.tsx`. Before writing the body, open `lib/tiptap/render.tsx` and use its actual exported renderer name and props.

```tsx
import { notFound } from 'next/navigation'
import { getEvent } from '@/lib/events'
import { formatParisDate, formatParisTime } from '@/lib/paris-time'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const event = await getEvent(slug)
  if (!event) return { title: 'Événement introuvable' }
  return { title: event.title, description: event.excerpt }
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params

  // The only surface whose answer depends on who is asking. There is no
  // visibility check here and there must not be one: getEvent runs as the
  // caller, RLS decides, and a caller who may not see this event receives
  // null and therefore a 404 — indistinguishable from an event that does
  // not exist, which is the point.
  const event = await getEvent(slug)
  if (!event) notFound()

  return (
    <article className="mx-auto max-w-2xl py-8">
      <span className="label-caps block text-secondaire">{event.categoryLabel}</span>
      <h1 className="mt-2 mb-4 text-3xl">{event.title}</h1>

      <p className="mb-6 text-secondaire">
        {formatParisDate(event.startsAt)}
        {!event.allDay && ` — ${formatParisTime(event.startsAt)}`}
        {!event.allDay && event.endsAt && ` à ${formatParisTime(event.endsAt)}`}
        {event.place && ` — ${event.place}`}
      </p>

      {/* Replace with lib/tiptap/render.tsx's actual export. */}
      <RenderTipTap doc={event.content} />
    </article>
  )
}
```

- [ ] **Step 4: Implement the members' agenda page**

Create `app/(public)/espace-membres/agenda/page.tsx`:

```tsx
import { Agenda } from '@/components/agenda/Agenda'
import { monthBounds, parseMonth, parseView } from '@/lib/agenda-params'
import { listAgenda } from '@/lib/events'

export const metadata = { title: 'Agenda', robots: { index: false } }

export default async function MembersAgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string | string[]; mois?: string | string[] }>
}) {
  const params = await searchParams
  const view = parseView(params.vue)
  const { year, month } = parseMonth(params.mois, new Date())
  const { from, to } = monthBounds(year, month)

  // The surrounding layout is NOT the data barrier — Next renders a page in
  // parallel with its layout, so its early return hides pixels, not data.
  // What keeps a stranger's response body empty here is RLS: an
  // unauthenticated or unapproved caller simply receives no 'membres' rows.
  const { entries, unavailable } = await listAgenda(from, to, 'membre')

  return (
    <div className="mx-auto max-w-3xl py-8">
      <h1 className="mb-8 text-3xl">Agenda</h1>
      {unavailable ? (
        <p className="text-secondaire">L&apos;agenda est momentanément indisponible.</p>
      ) : (
        <Agenda
          entries={entries}
          view={view}
          year={year}
          month={month}
          basePath="/espace-membres/agenda"
        />
      )}
    </div>
  )
}
```

- [ ] **Step 5: Add the card to the members' landing page**

In `app/(public)/espace-membres/page.tsx`, add as the **first** `<li>` in the existing list, matching the two cards already there exactly:

```tsx
        <li>
          <Link
            href="/espace-membres/agenda"
            className="block rounded-sm border border-foret/20 p-5 hover:border-laiton"
          >
            <span className="label-caps block text-foret">Agenda</span>
            <span className="mt-1 block text-sm text-secondaire">
              Les concours, entraînements et rendez-vous de la compagnie.
            </span>
          </Link>
        </li>
```

- [ ] **Step 6: Write the end-to-end tests**

Create `tests/e2e/agenda.spec.ts`. Reuse `createApprovedMember`, `createPublisher` and `deletePublisher` from `tests/e2e/fixtures.ts`, and read that file first for the existing `signIn` pattern in `tests/e2e/members-area.spec.ts`.

```ts
import { test, expect } from '@playwright/test'
import { createApprovedMember, deletePublisher } from './fixtures'
import { createClient } from '@supabase/supabase-js'

const PASSWORD = 'motdepasse-de-test-42'
const MEMBER_EMAIL = `agenda-membre-${Date.now()}@example.test`
const STAMP = Date.now()
const PUBLIC_SLUG = `agenda-public-${STAMP}`
const MEMBERS_SLUG = `agenda-membres-${STAMP}`
const MEMBERS_TITLE = `Réunion confidentielle ${STAMP}`

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } },
)

let memberId: string

// Slugs carry a timestamp and both rows are deleted afterwards: gallery.spec
// and publishing.spec leave fixed-slug fixtures behind, so a second local run
// without `npx supabase db reset` fails on duplicates. Do not add to that.
test.beforeAll(async () => {
  memberId = await createApprovedMember(MEMBER_EMAIL, PASSWORD, 'Membre Agenda')
  const soon = new Date(Date.now() + 7 * 86_400_000).toISOString()
  await admin.from('events').insert([
    {
      slug: PUBLIC_SLUG,
      title: `Concours ouvert ${STAMP}`,
      category_slug: 'concours',
      visibility: 'public',
      place: 'Stade Le Tiec',
      starts_at: soon,
    },
    {
      slug: MEMBERS_SLUG,
      title: MEMBERS_TITLE,
      category_slug: 'vie_de_la_compagnie',
      visibility: 'membres',
      starts_at: soon,
    },
  ])
})

test.afterAll(async () => {
  await admin.from('events').delete().in('slug', [PUBLIC_SLUG, MEMBERS_SLUG])
  await deletePublisher(memberId)
})

async function signIn(page: import('@playwright/test').Page, email: string) {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  // Waiting for the redirect is what proves the Set-Cookie landed; without
  // it the next navigation can race the cookie write and arrive signed out.
  await expect(page).toHaveURL(/\/admin\/articles/)
}

test('a visitor sees public events on the agenda', async ({ page }) => {
  await page.goto('/agenda')
  await expect(page.getByText(`Concours ouvert ${STAMP}`)).toBeVisible()
})

test("a members-only event is absent from an anonymous visitor's response body", async ({
  page,
}) => {
  // Asserted against the raw body, not the DOM. Cycle 1 proved data can sit
  // in the flight payload while the screen shows nothing, so a getByText
  // assertion cannot see this class of leak.
  const list = await page.request.get('/agenda')
  expect(await list.text()).not.toContain(MEMBERS_TITLE)

  const detail = await page.request.get(`/agenda/${MEMBERS_SLUG}`)
  expect(detail.status()).toBe(404)
})

test('an approved member sees the members-only event and can open it', async ({ page }) => {
  await signIn(page, MEMBER_EMAIL)

  await page.goto('/espace-membres/agenda')
  await expect(page.getByText(MEMBERS_TITLE)).toBeVisible()

  await page.goto(`/agenda/${MEMBERS_SLUG}`)
  await expect(page.getByRole('heading', { name: MEMBERS_TITLE })).toBeVisible()
})

test('the grid view renders and month navigation works', async ({ page }) => {
  await page.goto('/agenda?vue=grille')
  await expect(page.locator('table')).toBeVisible()

  await page.goto('/agenda?vue=grille&mois=2026-09')
  await expect(page.getByText('septembre 2026')).toBeVisible()
})

test('a malformed month parameter falls back instead of erroring', async ({ page }) => {
  const response = await page.request.get('/agenda?mois=septembre')
  expect(response.status()).toBe(200)
})

test('the agenda is reachable from the main navigation', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Agenda' }).first().click()
  await expect(page).toHaveURL(/\/agenda/)
})
```

- [ ] **Step 7: Run everything**

```bash
npm test && npm run typecheck && npm run lint && npm run build
npm run test:e2e -- agenda.spec.ts
```
Expected: PASS.

- [ ] **Step 8: Negative control on the leak test**

Temporarily change the public page's `listAgenda(from, to, 'public')` to `'membre'` and confirm **"a members-only event is absent from an anonymous visitor's response body"** still passes — it must, because RLS refuses those rows to an anonymous caller regardless of what the page asks for. Then, separately, sign in as the member and load `/agenda`: the members-only event **must not** appear there either once you restore `'public'`.

Restore, and record both observations in your report file. This control establishes the distinction the whole data layer rests on: the scope argument is narrowing, and RLS is the thing that makes the leak impossible.

- [ ] **Step 9: Commit**

```bash
git add app/\(public\)/agenda app/\(public\)/espace-membres lib/nav.ts tests/e2e/agenda.spec.ts tests/unit/nav.test.ts
git commit -m "feat: add the public and members' agenda routes with a shared detail page"
```

---

## Task 6: Admin — one-off events

**Files:**
- Create: `lib/admin/events.ts`, `app/admin/agenda/page.tsx`, `app/admin/agenda/actions.ts`, `app/admin/agenda/nouveau/page.tsx`, `app/admin/agenda/[id]/page.tsx`, `components/admin/EventEditor.tsx`
- Modify: `components/admin/AdminNav.tsx`
- Test: `tests/unit/admin-events.test.ts`, add to `tests/e2e/agenda.spec.ts`

**Interfaces:**
- Consumes: `uniqueSlug` from `lib/admin/posts.ts`; `createServerClient`; `parisInstant`, `parisParts` from `lib/paris-time.ts`; the TipTap setup in `components/admin/PostEditor.tsx` — **read that file and follow it rather than inventing a second editor configuration**.
- Produces: `suggestEventSlug(title, startsAt, taken): string`, `toParisInstant(dateValue, timeValue): Date`, `saveEvent(formData)`, `deleteEvent(formData)`.

- [ ] **Step 1: Write the failing unit tests**

Create `tests/unit/admin-events.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { suggestEventSlug, toParisInstant } from '@/lib/admin/events'

describe('suggestEventSlug', () => {
  it('appends the year so next season does not collide', () => {
    expect(suggestEventSlug('Concours en salle', new Date('2026-11-14T09:00:00Z'), [])).toBe(
      'concours-en-salle-2026',
    )
  })

  it('uses the Paris year at a new year boundary', () => {
    // 31 December 23:30 UTC is already 1 January in Paris, so the year in
    // the slug must come from the Paris calendar, not from UTC.
    expect(suggestEventSlug('Galette des rois', new Date('2026-12-31T23:30:00Z'), [])).toBe(
      'galette-des-rois-2027',
    )
  })

  it('is documented as mangling ligatures', () => {
    // lib/slug.ts decomposes accents via NFD, which does not split the
    // ligatures œ and æ — so "Vœux" becomes "v-ux", not "voeux". This is
    // pre-existing (it affects post slugs too) and is asserted rather than
    // fixed here so the behaviour is recorded rather than discovered by a
    // club member looking at a URL. Fixing it belongs in its own change.
    expect(suggestEventSlug('Vœux', new Date('2027-01-05T12:00:00Z'), [])).toBe('v-ux-2027')
  })

  it('disambiguates when the slug is taken', () => {
    expect(
      suggestEventSlug('Concours en salle', new Date('2026-11-14T09:00:00Z'), [
        'concours-en-salle-2026',
      ]),
    ).toBe('concours-en-salle-2026-2')
  })
})

describe('toParisInstant', () => {
  it('reads a form date and time as Paris wall clock', () => {
    expect(toParisInstant('2026-11-14', '09:00').toISOString()).toBe('2026-11-14T08:00:00.000Z')
  })

  it('is correct in summer', () => {
    expect(toParisInstant('2026-07-14', '09:00').toISOString()).toBe('2026-07-14T07:00:00.000Z')
  })

  it('treats a missing time as midnight, for all-day events', () => {
    expect(toParisInstant('2026-11-14', '').toISOString()).toBe('2026-11-13T23:00:00.000Z')
  })
})
```

- [ ] **Step 2: Run and confirm failure**

Run: `npm test -- tests/unit/admin-events.test.ts`
Expected: FAIL — unresolved import.

- [ ] **Step 3: Implement `lib/admin/events.ts`**

```ts
import { parisInstant, parisParts } from '@/lib/paris-time'
import { slugify, withSuffix } from '@/lib/slug'

/**
 * Suggest a slug carrying the event's year, so this season's "Concours en
 * salle" does not collide with next season's. The database's unique
 * constraint remains the real guarantee; this exists so the editor offers a
 * working slug instead of surfacing a constraint violation.
 *
 * The year comes from the Paris calendar, not UTC: an event at 00:30 on
 * 1 January is a January event to the club.
 */
export function suggestEventSlug(title: string, startsAt: Date, taken: string[]): string {
  const base = `${slugify(title)}-${parisParts(startsAt).year}`
  if (!taken.includes(base)) return base

  let n = 2
  while (taken.includes(withSuffix(base, n))) n += 1
  return withSuffix(base, n)
}

/**
 * A `<input type="date">` and `<input type="time">` pair, read as Paris wall
 * clock. An admin typing 09:00 means nine in the morning at the club — not
 * nine UTC, and not nine wherever the server happens to run.
 */
export function toParisInstant(dateValue: string, timeValue: string): Date {
  const [year, month, day] = dateValue.split('-').map(Number)
  const [hours, minutes] = timeValue ? timeValue.split(':').map(Number) : [0, 0]
  return parisInstant(year, month, day, hours, minutes)
}
```

- [ ] **Step 4: Run and confirm it passes**

Run: `npm test -- tests/unit/admin-events.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement the server actions**

Create `app/admin/agenda/actions.ts`. Read `app/admin/articles/actions.ts` first and follow its shape — the session check, the French error strings, the `revalidatePath` set and the redirect.

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { suggestEventSlug, toParisInstant } from '@/lib/admin/events'
import type { Json } from '@/lib/supabase/types'

const VISIBILITIES = ['brouillon', 'membres', 'public'] as const

/**
 * No is_publisher() check here, deliberately. The write policy on `events`
 * is the gate, and re-checking in application code would create a second
 * definition that can drift from the first. A non-publisher's write simply
 * affects no rows.
 */
export async function saveEvent(formData: FormData) {
  const supabase = await createServerClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée. Reconnectez-vous.' }

  const id = formData.get('id') ? String(formData.get('id')) : null
  const title = String(formData.get('title') ?? '').trim()
  const excerpt = String(formData.get('excerpt') ?? '').trim()
  const place = String(formData.get('place') ?? '').trim()
  const categorySlug = String(formData.get('categorySlug') ?? '')
  const startsDate = String(formData.get('startsDate') ?? '')
  const startsTime = String(formData.get('startsTime') ?? '')
  const endsDate = String(formData.get('endsDate') ?? '')
  const endsTime = String(formData.get('endsTime') ?? '')
  const allDay = formData.get('allDay') === 'on'

  const rawVisibility = String(formData.get('visibility') ?? '')
  const visibility = (VISIBILITIES as readonly string[]).includes(rawVisibility)
    ? rawVisibility
    : 'brouillon'

  if (!title) return { error: 'Le titre est obligatoire.' }
  if (!startsDate) return { error: 'La date est obligatoire.' }
  if (!categorySlug) return { error: 'La catégorie est obligatoire.' }

  let content: unknown
  try {
    content = JSON.parse(String(formData.get('content') ?? '{}'))
  } catch {
    return { error: "Le contenu de l'éditeur est illisible." }
  }

  const startsAt = toParisInstant(startsDate, allDay ? '' : startsTime)
  const endsAt = endsDate ? toParisInstant(endsDate, allDay ? '' : endsTime) : null

  if (endsAt && endsAt < startsAt) {
    return { error: 'La fin ne peut pas précéder le début.' }
  }

  const row = {
    title,
    excerpt,
    place,
    category_slug: categorySlug,
    visibility,
    starts_at: startsAt.toISOString(),
    ends_at: endsAt?.toISOString() ?? null,
    all_day: allDay,
    content: content as Json,
  }

  if (id) {
    const { error } = await supabase.from('events').update(row).eq('id', id)
    if (error) return { error: "L'enregistrement a échoué." }
  } else {
    const { data: existing } = await supabase.from('events').select('slug')
    const slug = suggestEventSlug(title, startsAt, (existing ?? []).map((e) => e.slug))

    const { error } = await supabase
      .from('events')
      .insert({ ...row, slug, author_id: user.id })
    if (error) {
      // The unique constraint is the real guarantee behind the suggestion.
      return error.code === '23505'
        ? { error: 'Un événement porte déjà cette adresse. Modifiez le titre.' }
        : { error: "L'enregistrement a échoué." }
    }
  }

  revalidatePath('/agenda')
  revalidatePath('/espace-membres/agenda')
  revalidatePath('/admin/agenda')
  revalidatePath('/')
  redirect('/admin/agenda')
}

export async function deleteEvent(formData: FormData) {
  const supabase = await createServerClient()
  const id = String(formData.get('id') ?? '')
  if (!id) return { error: 'Événement introuvable.' }

  const { error } = await supabase.from('events').delete().eq('id', id)
  if (error) return { error: 'La suppression a échoué.' }

  revalidatePath('/agenda')
  revalidatePath('/espace-membres/agenda')
  revalidatePath('/admin/agenda')
  revalidatePath('/')
  redirect('/admin/agenda')
}
```

- [ ] **Step 6: Implement the editor component**

Create `components/admin/EventEditor.tsx`. Open `components/admin/PostEditor.tsx` and reuse its TipTap `useEditor` configuration, `EditorToolbar`, hidden-`content` field and error rendering **verbatim in structure** — do not configure a second, divergent editor. The fields it adds:

- `title` (text, required), `excerpt` (textarea), `place` (text)
- `categorySlug` — a `<select>` populated from a `categories: { slug: string; label: string }[]` prop, never a hard-coded list
- `startsDate` / `startsTime`, `endsDate` / `endsTime` (`<input type="date">`, `<input type="time">`)
- `allDay` (checkbox) — when checked, the time inputs are disabled
- `visibility` — a `<select>` with `brouillon` / `membres` / `public`, labelled "Brouillon", "Réservé aux membres", "Public", defaulting to `brouillon` for a new event
- a hidden `id` when editing

Deletion lives on the edit page, in its own `<form action={deleteEvent}>`, behind a confirmation that **names the event**:

```tsx
<button
  type="submit"
  className="label-caps text-secondaire hover:text-foret"
  // Cycle 1 shipped a one-click destructive "Refuser" on the member screen
  // and it was a review finding. Naming the target is the difference between
  // a confirmation and a speed bump.
  onClick={(e) => {
    if (!confirm(`Supprimer définitivement « ${title} » ?`)) e.preventDefault()
  }}
>
  Supprimer
</button>
```

- [ ] **Step 7: Implement the admin routes**

`app/admin/agenda/page.tsx` lists events (title, date, category, visibility) with a link to `/admin/agenda/nouveau` and one per row to `/admin/agenda/<id>`. It reads through `createServerClient()` — the caller's own session, so RLS shows a publisher every rung of the ladder.

`app/admin/agenda/nouveau/page.tsx` and `app/admin/agenda/[id]/page.tsx` fetch the category list and render `EventEditor`. Remember `params` is a Promise.

- [ ] **Step 8: Add the nav entry**

In `components/admin/AdminNav.tsx`, after the Galerie link:

```tsx
        <Link href="/admin/agenda" className="label-caps text-foret">Agenda</Link>
```

Not gated on `isAdmin` — events are a publisher capability, like articles and the gallery.

- [ ] **Step 9: Add the end-to-end test**

Append to `tests/e2e/agenda.spec.ts`, creating and cleaning up its own publisher:

```ts
test('a publisher creates a public event and it appears on the agenda', async ({ page }) => {
  const email = `agenda-auteur-${Date.now()}@example.test`
  const title = `Concours créé ${Date.now()}`
  const id = await createPublisher(email, PASSWORD)
  try {
    await signIn(page, email)
    await page.goto('/admin/agenda/nouveau')

    await page.getByLabel('Titre').fill(title)
    await page.getByLabel('Date').fill('2027-05-15')
    await page.getByLabel('Heure de début').fill('09:00')
    await page.getByLabel('Lieu').fill('Stade Le Tiec')
    await page.getByLabel('Catégorie').selectOption('concours')
    await page.getByLabel('Visibilité').selectOption('public')
    await page.getByRole('button', { name: 'Enregistrer' }).click()

    // The list, not the form: proves the row reached the database rather
    // than that the input still holds what was typed.
    await expect(page).toHaveURL(/\/admin\/agenda$/)
    await expect(page.getByText(title)).toBeVisible()

    await page.goto('/agenda?mois=2027-05')
    await expect(page.getByText(title)).toBeVisible()
  } finally {
    await admin.from('events').delete().eq('title', title)
    await deletePublisher(id)
  }
})
```

Add `createPublisher` to the existing import from `./fixtures`.

- [ ] **Step 10: Run everything and commit**

```bash
npm test && npm run typecheck && npm run lint && npm run build
npm run test:e2e -- agenda.spec.ts
git add lib/admin/events.ts app/admin/agenda components/admin tests/unit/admin-events.test.ts tests/e2e/agenda.spec.ts
git commit -m "feat: add admin create, edit and delete for one-off events"
```

---

## Task 7: Admin — recurring series and cancelled dates

**Files:**
- Create: `app/admin/agenda/series/nouveau/page.tsx`, `app/admin/agenda/series/[id]/page.tsx`, `components/admin/SeriesEditor.tsx`
- Modify: `app/admin/agenda/actions.ts`, `app/admin/agenda/page.tsx`
- Test: add to `tests/e2e/agenda.spec.ts`

**Interfaces:**
- Consumes: everything from Task 6, plus `expandSeries` from `lib/recurrence.ts` for the cancelled-date preview count.
- Produces: `saveSeries(formData)`, `deleteSeries(formData)`, `addSeriesException(formData)`, `removeSeriesException(formData)`.

- [ ] **Step 1: Extend the server actions**

Append to `app/admin/agenda/actions.ts`, following `saveEvent`'s shape exactly — same session check, same French errors, same `revalidatePath` set:

- `saveSeries(formData)` reads `id`, `title`, `excerpt`, `place`, `categorySlug`, `visibility`, `weekday` (1-7, rejecting anything else with "Le jour de la semaine est invalide."), `startsTime`, `endsTime`, `seasonStart`, `seasonEnd`. It rejects `seasonEnd < seasonStart` with "La fin de saison ne peut pas précéder le début." and `endsTime <= startsTime` with "L'heure de fin doit suivre l'heure de début." Times and dates go to the database as the plain `time` and `date` strings the form provides — **no timezone conversion**, because a rule has no instant; only its occurrences do, and those are built by `expandSeries` at read time.
- `deleteSeries(formData)` deletes by id. The `on delete cascade` removes its exceptions.
- `addSeriesException(formData)` inserts `{ series_id, cancelled_on, reason }`, mapping error code `23505` to "Cette date est déjà annulée."
- `removeSeriesException(formData)` deletes by `(series_id, cancelled_on)`.

All four `revalidatePath('/agenda')`, `revalidatePath('/espace-membres/agenda')`, `revalidatePath('/admin/agenda')` and `revalidatePath('/')`.

- [ ] **Step 2: Implement the series editor**

Create `components/admin/SeriesEditor.tsx`, reusing `PostEditor`'s TipTap setup as in Task 6. Fields: `title`, `excerpt`, `place`, `categorySlug` (from the `categories` prop), `visibility`, `weekday` (a `<select>` of Lundi…Dimanche with values 1-7), `startsTime`, `endsTime`, `seasonStart`, `seasonEnd`.

Below the form, when editing an existing series, a **Dates annulées** section:

- the existing exceptions, each with its date, its optional reason, and a remove button
- a small add form: a `<input type="date">`, an optional reason, and a submit
- the count of remaining occurrences, computed with `expandSeries(series, cancelled, seasonStartInstant, seasonEndInstant)` — so an admin can see the effect of a cancellation before trusting it

Deletion of the whole series uses the same named confirmation as Task 6:

```tsx
onClick={(e) => {
  if (!confirm(`Supprimer définitivement « ${title} » et toutes ses dates annulées ?`)) {
    e.preventDefault()
  }
}}
```

- [ ] **Step 3: Add series to the admin list page**

In `app/admin/agenda/page.tsx`, add a second section below the events, headed "Séries récurrentes", listing each series' title, its rule rendered as "Mardi, 18h00 – 20h30", its season, its category and its visibility, plus a link to `/admin/agenda/series/nouveau`.

- [ ] **Step 4: Write the end-to-end test**

Append to `tests/e2e/agenda.spec.ts`:

```ts
test('a publisher creates a series, and cancelling a date removes that occurrence', async ({
  page,
}) => {
  const email = `agenda-serie-${Date.now()}@example.test`
  const title = `Entraînement créé ${Date.now()}`
  const id = await createPublisher(email, PASSWORD)
  try {
    await signIn(page, email)
    await page.goto('/admin/agenda/series/nouveau')

    await page.getByLabel('Titre').fill(title)
    await page.getByLabel('Jour').selectOption('2') // mardi
    await page.getByLabel('Heure de début').fill('18:00')
    await page.getByLabel('Heure de fin').fill('20:30')
    await page.getByLabel('Début de saison').fill('2027-09-01')
    await page.getByLabel('Fin de saison').fill('2027-09-30')
    await page.getByLabel('Catégorie').selectOption('entrainement')
    await page.getByLabel('Visibilité').selectOption('public')
    await page.getByRole('button', { name: 'Enregistrer' }).click()

    await expect(page).toHaveURL(/\/admin\/agenda$/)

    // September 2027 has Tuesdays on the 7th, 14th, 21st and 28th.
    await page.goto('/agenda?mois=2027-09')
    await expect(page.getByText(title)).toHaveCount(4)

    // Cancel one and confirm the calendar loses exactly that occurrence.
    await page.goto('/admin/agenda')
    await page.getByRole('link', { name: title }).click()
    await page.getByLabel('Date à annuler').fill('2027-09-14')
    await page.getByRole('button', { name: 'Annuler cette date' }).click()

    await page.goto('/agenda?mois=2027-09')
    await expect(page.getByText(title)).toHaveCount(3)
  } finally {
    await admin.from('event_series').delete().eq('title', title)
    await deletePublisher(id)
  }
})
```

The count assertion is the point: 4 before and 3 after could not both be true without the exception actually reaching the database and `expandSeries` honouring it.

- [ ] **Step 5: Run everything and commit**

```bash
npm test && npm run typecheck && npm run lint && npm run build
npm run test:e2e -- agenda.spec.ts
git add app/admin/agenda components/admin/SeriesEditor.tsx tests/e2e/agenda.spec.ts
git commit -m "feat: add admin management of recurring series and cancelled dates"
```

---

## Task 8: The homepage's upcoming events

**Files:**
- Create: `components/home/UpcomingEvents.tsx`
- Modify: `app/(public)/page.tsx`
- Test: add to `tests/e2e/agenda.spec.ts`

**Interfaces:**
- Consumes: `listUpcomingPublicEvents` from `lib/events.ts`; `SectionHeading` from `components/ui/SectionHeading`; `formatParisDate`, `formatParisTime` from `lib/paris-time.ts`.
- Produces: `<UpcomingEvents />`, a server component taking no props.

- [ ] **Step 1: Implement the component**

Create `components/home/UpcomingEvents.tsx`, mirroring the existing Actualités block in `app/(public)/page.tsx` exactly — `SectionHeading`, a three-column grid, an `unavailable` message, an empty message, and a trailing link:

```tsx
import Link from 'next/link'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { listUpcomingPublicEvents } from '@/lib/events'
import { formatParisDate, formatParisTime } from '@/lib/paris-time'

/**
 * The next few one-off public events. Series occurrences are deliberately
 * excluded by listUpcomingPublicEvents: training would fill this every week,
 * and the homepage announces what is different about this month, not the
 * weekly routine.
 */
export async function UpcomingEvents() {
  const { events, unavailable } = await listUpcomingPublicEvents(3)

  return (
    <section className="mb-20">
      <SectionHeading kicker="Agenda" title="Prochains événements" />

      {unavailable ? (
        <p className="text-secondaire">L&apos;agenda est momentanément indisponible.</p>
      ) : events.length === 0 ? (
        <p className="text-secondaire">Aucun événement à venir pour le moment.</p>
      ) : (
        <>
          <div className="grid gap-6 md:grid-cols-3">
            {events.map((event) => (
              <Link
                key={event.id}
                href={`/agenda/${event.slug}`}
                className="block rounded-sm border border-foret/20 p-5 hover:border-laiton"
              >
                <span className="label-caps block text-secondaire">{event.categoryLabel}</span>
                <span className="mt-1 block text-foret">{event.title}</span>
                <span className="mt-1 block text-sm text-secondaire">
                  {formatParisDate(event.startsAt)}
                  {!event.allDay && ` — ${formatParisTime(event.startsAt)}`}
                  {event.place && ` — ${event.place}`}
                </span>
              </Link>
            ))}
          </div>
          <Link
            href="/agenda"
            className="label-caps mt-6 inline-block text-foret transition-colors hover:text-sauge"
          >
            Tout l&apos;agenda →
          </Link>
        </>
      )}
    </section>
  )
}
```

- [ ] **Step 2: Place it on the homepage**

In `app/(public)/page.tsx`, import `UpcomingEvents` and render `<UpcomingEvents />` between the closing `</section>` of the Actualités block and `<DisciplinesGrid />`.

- [ ] **Step 3: Add the end-to-end test**

Append to `tests/e2e/agenda.spec.ts`:

```ts
test('the homepage lists an upcoming public event and no training occurrence', async ({ page }) => {
  const seriesTitle = `Entraînement homepage ${STAMP}`
  const today = new Date()
  await admin.from('event_series').insert({
    title: seriesTitle,
    category_slug: 'entrainement',
    visibility: 'public',
    weekday: 1,
    starts_time: '18:00',
    season_start: today.toISOString().slice(0, 10),
    season_end: new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10),
  })
  try {
    await page.goto('/')
    await expect(page.getByText(`Concours ouvert ${STAMP}`)).toBeVisible()
    // The rule the section exists to enforce: the weekly routine stays off
    // the homepage even though it is public and imminent.
    await expect(page.getByText(seriesTitle)).toHaveCount(0)
  } finally {
    await admin.from('event_series').delete().eq('title', seriesTitle)
  }
})
```

- [ ] **Step 4: Run everything and commit**

```bash
npm test && npm run typecheck && npm run lint && npm run build
npm run test:e2e
git add components/home/UpcomingEvents.tsx app/\(public\)/page.tsx tests/e2e/agenda.spec.ts
git commit -m "feat: show the next public events on the homepage"
```

- [ ] **Step 5: Update the handoff document**

Add to `docs/HANDOFF.md` §1, in the club-verification table:

| What | Where | Status |
|---|---|---|
| **Event categories** | `supabase/migrations/0009_events.sql` | **UNVERIFIED** — confirm the four names with the club's assembly. Unlike the member titles, revising this is an `INSERT`/`UPDATE` in the Supabase dashboard, not a migration |

And correct §5, which claims the homepage "leaves a place for prochains concours" — it did not; this cycle added that section.

Commit:

```bash
git add docs/HANDOFF.md
git commit -m "docs: record the event categories as club-verifiable"
```

---

## Self-Review

**Spec coverage.** §3.1 categories → Task 1. §3.2 events → Task 1. §3.3 ladder → Task 1 (schema + default test). §3.4 series and exceptions → Task 1. §3.5 expansion, DST, render timezone → Task 2. §4 access control, all four policy sets → Task 1 + its negative controls. §5 routes → Tasks 5, 6, 7; nav → Task 5 and Task 6; homepage → Task 8; URL parameters → Task 3 (parsing) and Task 4 (link building). §6 calendar, list and grid → Task 4. §7 admin, editors, named delete confirmation → Tasks 6 and 7. §8 testing → distributed, with the leak test in Task 5 and the negative-control tables in Tasks 1, 2 and 5. §9 failure handling → Task 3 (`unavailable`, `parseMonth` fallback) and Task 6 (slug collision). §10 and §11 are records, not requirements. §12 carried-forward items → the e2e teardown constraint is in Global Constraints and honoured by Tasks 5-8; the `PUBLIC` execute grant cleanup is explicitly *not* in this cycle.

**Type consistency.** `AgendaEntry` is defined in Task 3 and consumed unchanged in Tasks 4 and 8. `EventSeries` and `Occurrence` are defined in Task 2 and consumed in Task 3. `AgendaView` is defined in Task 3 and consumed in Task 4. `parisInstant` takes a 1-12 month everywhere. `weekday` is ISO 1-7 in the schema, in `EventSeries`, in `expandSeries` and in the admin `<select>`.

**One known gap, deliberate.** Tasks 6 and 7 describe the editor components and admin list pages in prose rather than complete code, because both are substantial forms whose every convention — TipTap configuration, toolbar, error rendering, form layout — must be copied from `components/admin/PostEditor.tsx` rather than invented. Writing them out here would produce a second, divergent editor configuration that looks authoritative. The field lists, the validation messages, the confirmation text and the tests are all specified exactly; the presentation follows the existing file.
