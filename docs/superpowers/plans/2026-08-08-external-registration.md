# Inscription externe — External Registration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an archer from another club, with no account, register for a half-day the board has opened to the public — with a hard capacity enforced by Postgres, and a confirmation on screen and by email.

**Architecture:** `anon` never touches the database. A server action validates, rate-limits and calls one `security definer` function that takes a row lock, decides whether the session is open and whether a place remains, and inserts. Two projections over `event_sessions`: the existing members-only roster, and a new anonymous-safe one exposing counts alone.

**Tech Stack:** Next.js 16.2.12 (App Router, async `params`, server actions), React 19.2.4, Supabase/Postgres with RLS, Resend, Tailwind 4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-08-08-external-registration-design.md`

## Global Constraints

- **The club is real. Never invent a date, a time, a price, a person's name, or a number of people.** Unconfirmed values stay at a default that reads as "unset" and are marked on screen.
- **The permanences feature is already used for more than the prix général** — the club runs it for range gardening too. **Nothing in this cycle may assume a session belongs to the prix général.** Both new columns default to closed; every existing session keeps its exact current behaviour. Task 1 makes this a named test.
- All user-facing copy is **French**.
- **`anon` gets no grant and no policy on `session_registrations`, and no execute on `register_for_session`.** The only writer is the server action, via `service_role`.
- **Authorisation and capacity live in Postgres, not in the action.** The action never counts places and never decides whether a session is open.
- The registration rate limiter **fails closed**. `lib/rate-limit.ts`'s contact limiter deliberately fails *open* — do not "make them consistent".
- Never log an email address, a phone number, or an IP. The limiter stores a salted SHA-256 of the IP only.
- Tailwind named tokens only. `--laiton` on `--parchemin-2` is 2.95:1 — never small text; `--sauge` is 4.99:1. No state communicated by colour alone.
- A session is a **date**, not an instant. Nothing may call `lib/paris-time.ts` on a session; use `formatSessionDate` from `lib/sessions.ts`.
- Test commands: `npm test`, `npm run test:e2e`, `npm run lint`, `npm run typecheck`, `npm run build`. **There is no `npm run test:unit`.** A single Vitest file: `npm test -- tests/rls/registrations.test.ts`.
- Migrations apply with `npx supabase db reset`; types regenerate with `npm run types:db`.
- **Migration `0010` is merged and being pushed to production. It is immutable.** This cycle adds `0011`.

## One deliberate deviation

**Task 6 specifies its end-to-end assertions in prose, not as literal code.** Every other test in this plan is written out in full. The exception is the same one cycle 5 made, for the same reason: all three of cycle 4's plan defects were test scaffolding written from memory of a file — a script name that did not exist, a helper called with the wrong arity, an assertion that would have failed unconditionally. `tests/e2e/fixtures.ts` is the file most likely to be misremembered, so Task 6's first step is to read it and `permanences.spec.ts` and take every helper name and arity from the source. Its assertions are enumerated precisely enough to review against. If that leaves real ambiguity, ask before writing.

---

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/0011_external_registration.sql` | Columns, `session_registrations`, `registration_rate_limit`, `register_for_session`, `list_public_sessions`, `list_session_registrations`, recreated `list_event_sessions` |
| `lib/registration-rate-limit.ts` | Fail-closed per-IP limiter for registrations |
| `lib/registration-email.ts` | The confirmation email — one template function, no logic |
| `lib/public-sessions.ts` | Anonymous-safe read of a public session list |
| `app/(public)/(vie-de-la-compagnie)/agenda/registration-actions.ts` | `registerForSession` — honeypot, validation, limit, RPC, email |
| `components/agenda/PublicRegistration.tsx` | The public block and form (client, `useActionState`) |
| `components/admin/RegistrantList.tsx` | Publisher's view of registrants, with delete |
| `tests/rls/registrations.test.ts` | Persona matrix, capacity concurrency, generality guard |
| `tests/unit/registration-validation.test.ts` | Field validation and result→message mapping |
| `tests/unit/registration-email.test.ts` | Template renders the French date and slot |
| `tests/unit/public-registration.test.tsx` | The block's rendering rules |
| `tests/e2e/inscription-externe.spec.ts` | Anonymous registration, duplicate, closed session, leak test |

---

## Task 1: Migration 0011 and its RLS suite

**Files:**
- Create: `supabase/migrations/0011_external_registration.sql`
- Create: `tests/rls/registrations.test.ts`
- Modify: `lib/supabase/types.ts` (regenerated, never hand-edited)

**Interfaces:**
- Consumes: `public.event_sessions`, `public.session_signups`, `public.profiles`, `public.is_publisher()`, `public.is_approved_member()` — all from migrations 0008–0010.
- Produces:
  - `event_sessions.public_registration boolean not null default false`, `event_sessions.public_capacity smallint not null default 0`
  - table `public.session_registrations` (`id`, `session_id`, `first_name`, `last_name`, `email`, `phone`, `club`, `created_at`)
  - table `public.registration_rate_limit` (`id`, `hashed_ip`, `created_at`)
  - `public.register_for_session(uuid, text, text, text, text, text) returns text` — `'ok' | 'complet' | 'ferme' | 'doublon'`
  - `public.list_public_sessions(uuid) returns table (id uuid, session_date date, slot text, note text, places_restantes integer)`
  - `public.list_session_registrations(uuid) returns table (id uuid, first_name text, last_name text, email text, phone text, club text, created_at timestamptz)`
  - `public.list_event_sessions(uuid)` — **recreated** with three added columns: `public_registration boolean`, `public_capacity smallint`, `registration_count integer`

- [ ] **Step 1: Write the failing RLS test**

Create `tests/rls/registrations.test.ts`:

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

  const { data: sessions, error: sessionError } = await admin
    .from('event_sessions')
    .insert([
      {
        event_id: eventId,
        session_date: '2026-05-16',
        slot: 'matin',
        target: 2,
        note: 'accueil au pas de tir',
        public_registration: true,
        public_capacity: 2,
      },
      // Deliberately created with NO public columns set, so it exercises
      // the defaults. This is the club's range-gardening permanence.
      { event_id: eventId, session_date: '2026-05-16', slot: 'apres_midi', target: 2 },
      {
        event_id: eventId,
        session_date: '2026-05-17',
        slot: 'matin',
        public_registration: true,
        public_capacity: 1,
      },
    ])
    .select('id, session_date, slot, public_capacity')
  if (sessionError) throw sessionError

  openId = sessions!.find((s) => s.session_date === '2026-05-16' && s.slot === 'matin')!.id
  closedId = sessions!.find((s) => s.slot === 'apres_midi')!.id
  onePlaceId = sessions!.find((s) => s.session_date === '2026-05-17')!.id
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
      const { data } = await client.rpc('list_event_sessions', { p_event_id: eventId })
      const open = (data ?? []).find((row: { id: string }) => row.id === openId)
      expect(open.registration_count).toBe(2)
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
      const { data, error } = await client.rpc('list_session_registrations', {
        p_session_id: openId,
      })
      expect(error).toBeNull()
      expect((data ?? []).length).toBe(2)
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- tests/rls/registrations.test.ts`
Expected: FAIL in `seed()` — `column "public_registration" of relation "event_sessions" does not exist`.

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/0011_external_registration.sql`:

```sql
-- Cycle 6. Inscription externe: an archer from another club, with no
-- account, registers for a half-day the board has opened to the public.
--
-- The permanences feature is already used for more than the prix général —
-- range gardening, among others. Both columns below default to CLOSED, so
-- every existing session keeps its exact behaviour and nothing here assumes
-- a session belongs to the prix général.
alter table public.event_sessions
  add column public_registration boolean not null default false,
  add column public_capacity smallint not null default 0
    check (public_capacity >= 0);

-- Name, email, phone and club: what the board needs to run the day, and
-- nothing more. No date of birth, no address, no licence number — visiting
-- archers may be minors, and a field not collected cannot leak.
create table public.session_registrations (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.event_sessions on delete cascade,
  first_name text not null,
  last_name  text not null,
  email      text not null,
  phone      text not null,
  club       text not null,
  created_at timestamptz not null default now()
);

-- 'Jean@club.fr' and 'jean@club.fr' are the same archer. Without lower(),
-- one place per person would be enforced only by the form.
create unique index session_registrations_one_per_email_idx
  on public.session_registrations (session_id, lower(email));

create index session_registrations_session_idx
  on public.session_registrations (session_id, created_at);

alter table public.session_registrations enable row level security;

-- anon gets NOTHING: no grant, no policy. A crafted PostgREST request from
-- a browser cannot reach this table at all. The only writer is
-- register_for_session(), called by the server action as service_role.
revoke all on public.session_registrations from anon, authenticated;
grant select, delete on public.session_registrations to authenticated, service_role;
grant insert on public.session_registrations to service_role;

-- Publishers read and delete; deleting is how a cancellation happens.
-- There is deliberately no member-level select policy: an approved member
-- sees only a count, through list_event_sessions.
create policy "publishers read registrations"
  on public.session_registrations for select to authenticated
  using (public.is_publisher());

create policy "publishers delete registrations"
  on public.session_registrations for delete to authenticated
  using (public.is_publisher());

-- Same shape as 0003's contact_rate_limit: a separate table rather than a
-- column on that one, because the contact form is live and this cycle must
-- not be able to break it. Only a salted hash of the IP, never the address.
create table public.registration_rate_limit (
  id uuid primary key default gen_random_uuid(),
  hashed_ip text not null,
  created_at timestamptz not null default now()
);

create index registration_rate_limit_lookup_idx
  on public.registration_rate_limit (hashed_ip, created_at desc);

alter table public.registration_rate_limit enable row level security;
-- No policies: only the service role, used by the server action, may touch
-- it. RLS alone is not enough — PostgREST also needs the table privilege.
revoke all on public.registration_rate_limit from anon, authenticated;
grant select, insert on public.registration_rate_limit to service_role;

-- Taking a place.
--
-- A "count, compare, insert" in the server action races: two archers submit
-- together, both read 11 of 12, both insert, and thirteen people arrive for
-- twelve targets. The row lock below is what makes the cap real, and it is
-- why this is plpgsql rather than a policy.
create function public.register_for_session(
  p_session_id uuid,
  p_first_name text,
  p_last_name  text,
  p_email      text,
  p_phone      text,
  p_club       text
) returns text                    -- 'ok' | 'complet' | 'ferme' | 'doublon'
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_open     boolean;
  v_capacity smallint;
  v_taken    integer;
begin
  select public_registration, public_capacity
    into v_open, v_capacity
    from public.event_sessions
   where id = p_session_id
     for update;

  -- One answer for "no such session" and "not open to the public": a
  -- stranger must not be able to probe which session ids exist.
  if not found or not v_open then
    return 'ferme';
  end if;

  select count(*) into v_taken
    from public.session_registrations
   where session_id = p_session_id;

  if v_taken >= v_capacity then
    return 'complet';
  end if;

  insert into public.session_registrations
    (session_id, first_name, last_name, email, phone, club)
  values (p_session_id, p_first_name, p_last_name, p_email, p_phone, p_club);

  return 'ok';
exception
  -- Turns the unique index into a message instead of a 500.
  when unique_violation then
    return 'doublon';
end;
$$;

revoke execute on function public.register_for_session(uuid, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.register_for_session(uuid, text, text, text, text, text)
  to service_role;

-- The anonymous-safe projection: arithmetic only. Never a name, never an
-- email, never anything about who staffs the session. This function and
-- list_event_sessions are two projections of one table, each shaped to its
-- audience; neither may grow the other's fields.
create function public.list_public_sessions(p_event_id uuid)
returns table (
  id uuid,
  session_date date,
  slot text,
  note text,
  places_restantes integer
)
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select
    s.id,
    s.session_date,
    s.slot,
    s.note,
    greatest(
      s.public_capacity - (
        select count(*)
          from public.session_registrations r
         where r.session_id = s.id
      ),
      0
    )::integer
  from public.event_sessions s
  where s.event_id = p_event_id
    and s.public_registration
  order by s.session_date, case s.slot when 'matin' then 0 else 1 end;
$$;

revoke execute on function public.list_public_sessions(uuid) from public;
grant execute on function public.list_public_sessions(uuid) to anon, authenticated;

-- The publisher's read of the registrants themselves. is_publisher() in the
-- WHERE, not a raising guard, so a non-publisher gets an empty set — same
-- shape as list_series_exceptions() in 0009.
create function public.list_session_registrations(p_session_id uuid)
returns table (
  id uuid,
  first_name text,
  last_name  text,
  email      text,
  phone      text,
  club       text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select r.id, r.first_name, r.last_name, r.email, r.phone, r.club, r.created_at
  from public.session_registrations r
  where r.session_id = p_session_id
    and public.is_publisher()
  order by r.created_at;
$$;

revoke execute on function public.list_session_registrations(uuid) from public, anon;
grant execute on function public.list_session_registrations(uuid) to authenticated;

-- list_event_sessions gains three columns. Postgres refuses to `create or
-- replace` a function whose returns-table signature changes, so it must be
-- dropped and recreated — and the drop takes its grants with it, which is
-- why the revoke/grant pair is re-issued below. Forgetting that leaves
-- every member's roster empty with no error at the call site.
drop function public.list_event_sessions(uuid);

create function public.list_event_sessions(p_event_id uuid)
returns table (
  id uuid,
  session_date date,
  slot text,
  target smallint,
  note text,
  member_ids uuid[],
  member_names text[],
  public_registration boolean,
  public_capacity smallint,
  registration_count integer
)
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select
    s.id,
    s.session_date,
    s.slot,
    s.target,
    s.note,
    coalesce(
      array_agg(p.id order by p.display_name, p.id) filter (where p.id is not null),
      '{}'::uuid[]
    ),
    coalesce(
      array_agg(p.display_name order by p.display_name, p.id) filter (where p.id is not null),
      '{}'::text[]
    ),
    s.public_registration,
    s.public_capacity,
    -- A scalar subquery, NOT a third left join. Joining registrations here
    -- would fan out against session_signups and multiply every member's
    -- name in the arrays above — a member signed up once would appear as
    -- many times as there are registrations.
    (
      select count(*)
        from public.session_registrations r
       where r.session_id = s.id
    )::integer
  from public.event_sessions s
  left join public.session_signups g on g.session_id = s.id
  -- The approved-only filter belongs in this join's ON, not the WHERE: a
  -- WHERE would reject rows whose p came back null — every session with no
  -- signups, and every session whose signees are all suspended — dropping
  -- whole sessions from the roster. Unchanged from 0010.
  left join public.profiles p
    on p.id = g.profile_id and p.status = 'approved'
  where s.event_id = p_event_id
    and public.is_approved_member()
  group by s.id, s.session_date, s.slot, s.target, s.note,
           s.public_registration, s.public_capacity
  order by s.session_date, case s.slot when 'matin' then 0 else 1 end;
$$;

revoke execute on function public.list_event_sessions(uuid) from public, anon;
grant execute on function public.list_event_sessions(uuid) to authenticated;
```

- [ ] **Step 4: Apply the migration**

Run: `npx supabase db reset`
Expected: completes without error, replaying all eleven migrations.

- [ ] **Step 5: Regenerate the database types**

Run: `npm run types:db`
Expected: `lib/supabase/types.ts` gains `session_registrations`, `registration_rate_limit`, the three new functions, and the widened `list_event_sessions`. Never hand-edit this file.

- [ ] **Step 6: Run the RLS suite**

Run: `npm test -- tests/rls/registrations.test.ts`
Expected: PASS.

Then run the whole suite — `npm test` — because `list_event_sessions` was recreated and `tests/rls/sessions.test.ts` from cycle 5 reads it. Expected: PASS. **If any cycle-5 test fails, that is the drop-and-recreate having changed something it should not have. Report it rather than adjusting the old test.**

- [ ] **Step 7: Mutation check — the row lock**

Remove ` for update` from the `select … into v_open, v_capacity` in `register_for_session`.

Run: `npx supabase db reset && npm test -- tests/rls/registrations.test.ts`
Expected: `serialises two simultaneous registrations for the last place` FAILS.

**If it still passes, the concurrency test is theatre — say so plainly in your report rather than restoring and moving on.** It may pass by luck if the two requests do not truly overlap; if that happens, say so and raise the contention (more concurrent calls) until it fails, then report what it took.

Restore ` for update`, reset, confirm green.

- [ ] **Step 8: Mutation check — the anon grant**

Add to the migration, after the revoke:

```sql
grant select on public.session_registrations to anon;
create policy "temporary leak" on public.session_registrations
  for select to anon using (true);
```

Run: `npx supabase db reset && npm test -- tests/rls/registrations.test.ts`
Expected: `cannot read a registration` FAILS.

Record which assertion actually went red. Restore, reset, confirm green.

- [ ] **Step 9: Verify the tree is clean of both mutations**

Run: `git diff supabase/migrations/0011_external_registration.sql`
Expected: no output.

- [ ] **Step 10: Commit**

```bash
git add supabase/migrations/0011_external_registration.sql tests/rls/registrations.test.ts lib/supabase/types.ts
git commit -m "feat: add public registration to sessions, enforced in Postgres"
```

---

## Task 2: The fail-closed rate limiter

**Files:**
- Create: `lib/registration-rate-limit.ts`
- Create: `tests/unit/registration-rate-limit.test.ts`

**Interfaces:**
- Consumes: `hashIp` from `lib/rate-limit.ts`; `public.registration_rate_limit` from Task 1.
- Produces: `async function isRegistrationRateLimited(hashedIp: string, windowMinutes?: number, max?: number): Promise<boolean>` — `true` means refuse.

- [ ] **Step 1: Read the limiter this one deliberately differs from**

Read `lib/rate-limit.ts` in full. Note its documented **fail-open** on a query error, and the reasoning: dropping a "how do I join?" enquiry is worse than letting spam through.

**This limiter fails CLOSED, for the opposite reason:** a session filled with junk under a hard cap takes real places from real archers and needs manual cleanup before the event. Do not "make them consistent".

- [ ] **Step 2: Write the failing test**

Create `tests/unit/registration-rate-limit.test.ts`:

```ts
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

const selectMock = vi.fn()
const insertMock = vi.fn()

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({
      select: selectMock,
      insert: insertMock,
    }),
  }),
}))

function countResult(count: number | null, error: unknown = null) {
  return {
    eq: () => ({ gte: () => Promise.resolve({ count, error }) }),
  }
}

describe('isRegistrationRateLimited', () => {
  beforeEach(() => {
    vi.resetModules()
    selectMock.mockReset()
    insertMock.mockReset()
    insertMock.mockResolvedValue({ error: null })
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key'
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('allows a caller under the limit, and records the attempt', async () => {
    selectMock.mockReturnValue(countResult(2))
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(false)
    expect(insertMock).toHaveBeenCalledOnce()
  })

  it('refuses a caller at the limit, and records nothing more', async () => {
    selectMock.mockReturnValue(countResult(5))
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(true)
    expect(insertMock).not.toHaveBeenCalled()
  })

  it('FAILS CLOSED when the counter is unreachable', async () => {
    // The opposite of lib/rate-limit.ts, deliberately. A session filled with
    // junk under a hard cap costs real archers real places.
    selectMock.mockReturnValue(countResult(null, { message: 'boom' }))
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(true)
  })

  it('fails closed when the attempt cannot be recorded', async () => {
    selectMock.mockReturnValue(countResult(0))
    insertMock.mockResolvedValue({ error: { message: 'boom' } })
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(true)
  })

  it('honours an explicit window and maximum', async () => {
    selectMock.mockReturnValue(countResult(3))
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash', 60, 3)).toBe(true)
  })
})
```

- [ ] **Step 3: Run it to verify it fails**

Run: `npm test -- tests/unit/registration-rate-limit.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/registration-rate-limit"`.

- [ ] **Step 4: Write the implementation**

Create `lib/registration-rate-limit.ts`:

```ts
import { createClient } from '@supabase/supabase-js'

/**
 * Uses the service role because registration_rate_limit has RLS enabled and
 * no policies — it must be unreachable from the browser.
 */
function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

/**
 * True means refuse this registration.
 *
 * DELIBERATELY FAILS CLOSED, unlike lib/rate-limit.ts's contact limiter,
 * which fails open and documents why. The two are different on purpose and
 * must not be "made consistent":
 *
 *   - A dropped contact enquiry is recoverable: the sender can telephone,
 *     and the club loses one message.
 *   - A registration session has a HARD capacity. If the counter is
 *     unreachable and this returned false, a script could fill every place
 *     for the prix général, and a volunteer would have to identify and
 *     delete the junk by hand before the event — while real archers were
 *     told "complet".
 *
 * Never log the IP or its hash, only that the check failed.
 */
export async function isRegistrationRateLimited(
  hashedIp: string,
  windowMinutes = 60,
  max = 5,
): Promise<boolean> {
  const supabase = adminClient()
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString()

  const { count, error: countError } = await supabase
    .from('registration_rate_limit')
    .select('id', { count: 'exact', head: true })
    .eq('hashed_ip', hashedIp)
    .gte('created_at', since)

  if (countError) {
    console.error('registration_rate_limit count failed, refusing:', countError.message)
    return true
  }

  if ((count ?? 0) >= max) return true

  const { error: insertError } = await supabase
    .from('registration_rate_limit')
    .insert({ hashed_ip: hashedIp })

  if (insertError) {
    // An attempt that cannot be recorded is an attempt that cannot be
    // counted next time, so allowing it would make the limit unbounded.
    console.error('registration_rate_limit insert failed, refusing:', insertError.message)
    return true
  }

  return false
}
```

- [ ] **Step 5: Run the test**

Run: `npm test -- tests/unit/registration-rate-limit.test.ts`
Expected: PASS.

- [ ] **Step 6: Mutation check**

Change `return true` in the `countError` branch to `return false`.
Run: `npm test -- tests/unit/registration-rate-limit.test.ts`
Expected: `FAILS CLOSED when the counter is unreachable` FAILS. Restore and confirm green.

- [ ] **Step 7: Commit**

```bash
git add lib/registration-rate-limit.ts tests/unit/registration-rate-limit.test.ts
git commit -m "feat: add a fail-closed rate limiter for public registration"
```

---

## Task 3: Validation, the email sample, and the server action

**Files:**
- Create: `lib/registration-email.ts`
- Create: `lib/registration-input.ts`
- Create: `app/(public)/(vie-de-la-compagnie)/agenda/registration-actions.ts`
- Create: `tests/unit/registration-validation.test.ts`
- Create: `tests/unit/registration-email.test.ts`

**Interfaces:**
- Consumes: `isRegistrationRateLimited` (Task 2); `hashIp` from `lib/rate-limit.ts`; `register_for_session` (Task 1); `formatSessionDate` and `SLOT_LABELS` and `type Slot` from `lib/sessions.ts`.
- Produces:
  - `type RegistrationInput = { firstName: string; lastName: string; email: string; phone: string; club: string }`
  - `function validateRegistration(raw: {...}): { input: RegistrationInput } | { error: string }`
  - `type RegistrationResult = 'ok' | 'complet' | 'ferme' | 'doublon'`
  - `function messageFor(result: RegistrationResult, sessionDate: string, slot: Slot): string`
  - `function registrationEmail(args: { eventTitle: string; sessionDate: string; slot: Slot; firstName: string }): { subject: string; text: string }`
  - `async function sendRegistrationEmail(to: string, body: { subject: string; text: string }): Promise<{ ok: boolean }>`
  - server action `registerForSession(formData: FormData)` returning `{ error: string } | { confirmed: string }`

- [ ] **Step 1: Write the failing validation test**

Create `tests/unit/registration-validation.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { messageFor, validateRegistration } from '@/lib/registration-input'

const good = {
  firstName: 'Camille',
  lastName: 'Durand',
  email: 'camille@example.test',
  phone: '06 00 00 00 00',
  club: 'Compagnie de Vincennes',
}

describe('validateRegistration', () => {
  it('accepts a complete entry and trims it', () => {
    const result = validateRegistration({ ...good, firstName: '  Camille  ' })
    expect('input' in result && result.input.firstName).toBe('Camille')
  })

  it.each(['firstName', 'lastName', 'email', 'phone', 'club'] as const)(
    'refuses a missing %s',
    (field) => {
      const result = validateRegistration({ ...good, [field]: '   ' })
      expect('error' in result).toBe(true)
    },
  )

  it('refuses an address that is not an email', () => {
    const result = validateRegistration({ ...good, email: 'camille-at-example' })
    expect('error' in result && result.error).toContain('e-mail')
  })

  it('refuses an absurdly long field rather than passing it to Postgres', () => {
    const result = validateRegistration({ ...good, club: 'x'.repeat(300) })
    expect('error' in result).toBe(true)
  })

  it('keeps a French phone number written with spaces', () => {
    const result = validateRegistration(good)
    expect('input' in result && result.input.phone).toBe('06 00 00 00 00')
  })
})

describe('messageFor', () => {
  it('confirms with the date and the slot in French', () => {
    expect(messageFor('ok', '2026-05-16', 'matin')).toContain('samedi 16 mai 2026')
    expect(messageFor('ok', '2026-05-16', 'matin')).toContain('Matin')
  })

  it('says the half-day is full', () => {
    expect(messageFor('complet', '2026-05-16', 'matin')).toContain('complète')
  })

  it('says registration is not open', () => {
    expect(messageFor('ferme', '2026-05-16', 'matin')).toContain('ne sont pas ouvertes')
  })

  it('says the person is already registered', () => {
    expect(messageFor('doublon', '2026-05-16', 'matin')).toContain('déjà inscrit')
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- tests/unit/registration-validation.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/registration-input"`.

- [ ] **Step 3: Write the validation module**

Create `lib/registration-input.ts`:

```ts
import { formatSessionDate, SLOT_LABELS, type Slot } from '@/lib/sessions'

export type RegistrationInput = {
  firstName: string
  lastName: string
  email: string
  phone: string
  club: string
}

export type RegistrationResult = 'ok' | 'complet' | 'ferme' | 'doublon'

/** Long enough for any real name, club or number; short enough to bound a row. */
const MAX_FIELD = 120

export function validateRegistration(raw: {
  firstName: string
  lastName: string
  email: string
  phone: string
  club: string
}): { input: RegistrationInput } | { error: string } {
  const input: RegistrationInput = {
    firstName: raw.firstName.trim(),
    lastName: raw.lastName.trim(),
    // Not lowercased: the archer's own capitalisation is theirs. The unique
    // index does the case-insensitive comparison in Postgres.
    email: raw.email.trim(),
    phone: raw.phone.trim(),
    club: raw.club.trim(),
  }

  if (!input.firstName || !input.lastName || !input.email || !input.phone || !input.club) {
    return { error: 'Tous les champs sont obligatoires.' }
  }

  if (Object.values(input).some((value) => value.length > MAX_FIELD)) {
    return { error: 'Un des champs est trop long.' }
  }

  // Same shape as the contact form's check. type="email" only validates in
  // the browser, and a direct POST can send anything.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
    return { error: 'Adresse e-mail invalide.' }
  }

  return { input }
}

/** The four answers register_for_session can give, in French. */
export function messageFor(
  result: RegistrationResult,
  sessionDate: string,
  slot: Slot,
): string {
  const when = `${formatSessionDate(sessionDate)}, ${SLOT_LABELS[slot].toLowerCase()}`

  switch (result) {
    case 'ok':
      return `Votre inscription est enregistrée pour le ${when} (${SLOT_LABELS[slot]}). Un courriel de confirmation vous a été envoyé.`
    case 'complet':
      return `Cette demi-journée est complète (${when}).`
    case 'ferme':
      return "Les inscriptions ne sont pas ouvertes pour cette demi-journée."
    case 'doublon':
      return `Vous êtes déjà inscrit pour le ${when}.`
  }
}
```

- [ ] **Step 4: Run the validation test**

Run: `npm test -- tests/unit/registration-validation.test.ts`
Expected: PASS. If `messageFor('ok', …)` fails on the exact French wording, read the actual output and adjust the ASSERTION to match a sentence that reads well — the test is about the date and slot being present, not about a particular phrasing. Report any change.

- [ ] **Step 5: Write the failing email test**

Create `tests/unit/registration-email.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { registrationEmail } from '@/lib/registration-email'

const args = {
  eventTitle: 'Prix général',
  sessionDate: '2026-05-16',
  slot: 'matin' as const,
  firstName: 'Camille',
}

describe('registrationEmail', () => {
  it('names the event in the subject', () => {
    expect(registrationEmail(args).subject).toContain('Prix général')
  })

  it('states the date in French and the slot', () => {
    const { text } = registrationEmail(args)
    expect(text).toContain('samedi 16 mai 2026')
    expect(text).toContain('Matin')
  })

  it('greets the archer by their first name', () => {
    expect(registrationEmail(args).text).toContain('Camille')
  })

  it('tells them how to cancel', () => {
    // There is no self-service cancellation this cycle, so the mail must say
    // what to do instead — otherwise the only route is silence.
    expect(registrationEmail(args).text).toContain('annuler')
  })

  it('renders the afternoon slot too', () => {
    const { text } = registrationEmail({ ...args, slot: 'apres_midi' })
    expect(text).toContain('Après-midi')
  })
})
```

- [ ] **Step 6: Run it to verify it fails**

Run: `npm test -- tests/unit/registration-email.test.ts`
Expected: FAIL — unresolved import.

- [ ] **Step 7: Write the email module**

Create `lib/registration-email.ts`:

```ts
import { Resend } from 'resend'
import { formatSessionDate, SLOT_LABELS, type Slot } from '@/lib/sessions'

/**
 * A SAMPLE the club is expected to rewrite. The wording lives here alone,
 * with no logic in it, so editing the text cannot break the send.
 *
 * Nothing here is invented: the event title, the date and the slot all come
 * from the caller. No price, no hour and no address appears, because none
 * has been confirmed — see the spec's §10.
 */
export function registrationEmail(args: {
  eventTitle: string
  sessionDate: string
  slot: Slot
  firstName: string
}): { subject: string; text: string } {
  const when = formatSessionDate(args.sessionDate)
  const slotLabel = SLOT_LABELS[args.slot]

  return {
    subject: `Inscription confirmée — ${args.eventTitle}`,
    text: [
      `Bonjour ${args.firstName},`,
      ``,
      `Votre inscription est enregistrée pour :`,
      ``,
      `    ${args.eventTitle}`,
      `    ${when}`,
      `    ${slotLabel}`,
      ``,
      `Pour annuler ou modifier votre inscription, répondez à ce courriel`,
      `ou contactez la Compagnie d'Arc de Fontenay-sous-Bois.`,
      ``,
      `À bientôt sur le pas de tir,`,
      `La Compagnie d'Arc de Fontenay-sous-Bois`,
    ].join('\n'),
  }
}

/**
 * Delivery is isolated here so swapping providers touches one file, matching
 * lib/email.ts.
 *
 * NOTE: while Resend is on its sandbox sender, this reaches only the address
 * that owns the Resend account and every other recipient is silently
 * dropped. The caller must treat a failure — and a silent success — as
 * non-fatal: the on-screen confirmation is what the archer can rely on.
 */
export async function sendRegistrationEmail(
  to: string,
  body: { subject: string; text: string },
): Promise<{ ok: boolean }> {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.CONTACT_SENDER

  if (!apiKey || !from) return { ok: false }

  try {
    const resend = new Resend(apiKey)
    const { error } = await resend.emails.send({
      from,
      to,
      subject: body.subject,
      text: body.text,
    })
    return { ok: !error }
  } catch {
    return { ok: false }
  }
}
```

- [ ] **Step 8: Run the email test**

Run: `npm test -- tests/unit/registration-email.test.ts`
Expected: PASS.

- [ ] **Step 9: Write the server action**

Create `app/(public)/(vie-de-la-compagnie)/agenda/registration-actions.ts`:

```ts
'use server'

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import { hashIp } from '@/lib/rate-limit'
import { isRegistrationRateLimited } from '@/lib/registration-rate-limit'
import { messageFor, validateRegistration, type RegistrationResult } from '@/lib/registration-input'
import { registrationEmail, sendRegistrationEmail } from '@/lib/registration-email'
import type { Slot } from '@/lib/sessions'

/**
 * register_for_session has execute revoked from anon AND authenticated, so
 * this action holds the only client that may call it. That is the whole
 * reason the service role appears here: the caller is anonymous, so there is
 * no auth.uid() for a policy to police.
 *
 * What this action decides is anti-abuse only — the honeypot, the rate
 * limit, the field shapes. Whether a session is open and whether a place
 * remains are decided inside the function, under a row lock. Do not move
 * either judgement up here.
 */
function serviceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

export async function registerForSession(formData: FormData) {
  // Honeypot: a hidden field only an automated submitter fills in. Report
  // success so the bot does not learn it was caught — same stance as
  // app/(public)/contacts/actions.ts.
  if (String(formData.get('site') ?? '')) {
    return { confirmed: 'Votre inscription est enregistrée.' }
  }

  const sessionId = String(formData.get('sessionId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  const sessionDate = String(formData.get('sessionDate') ?? '')
  const slot = String(formData.get('slot') ?? '') as Slot

  if (!sessionId) return { error: 'Demi-journée inconnue.' }
  if (slot !== 'matin' && slot !== 'apres_midi') {
    return { error: 'Demi-journée inconnue.' }
  }

  const validated = validateRegistration({
    firstName: String(formData.get('firstName') ?? ''),
    lastName: String(formData.get('lastName') ?? ''),
    email: String(formData.get('email') ?? ''),
    phone: String(formData.get('phone') ?? ''),
    club: String(formData.get('club') ?? ''),
  })
  if ('error' in validated) return { error: validated.error }

  const headerList = await headers()
  // Correct only because Vercel overwrites x-forwarded-for at its edge. On a
  // bare Node or Docker deploy without a trusted proxy, a caller could set
  // any IP and the limiter would silently stop working — the same caveat
  // app/(public)/contacts/actions.ts documents.
  const ip = headerList.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'inconnu'

  const salt = process.env.RATE_LIMIT_SALT
  if (!salt) {
    // No fallback: a hardcoded salt would make every stored hash trivially
    // reversible, turning the limiter's table into a plain-text visitor log.
    throw new Error('RATE_LIMIT_SALT is not set — cannot hash the visitor IP. Check .env.local.')
  }

  if (await isRegistrationRateLimited(hashIp(ip, salt))) {
    return { error: 'Trop de tentatives. Réessayez dans une heure.' }
  }

  const { data, error } = await serviceClient().rpc('register_for_session', {
    p_session_id: sessionId,
    p_first_name: validated.input.firstName,
    p_last_name: validated.input.lastName,
    p_email: validated.input.email,
    p_phone: validated.input.phone,
    p_club: validated.input.club,
  })

  if (error) {
    // Never log the email, the phone or the name.
    console.error('register_for_session failed:', error.message)
    return { error: "L'inscription a échoué. Réessayez plus tard." }
  }

  const result = data as RegistrationResult
  if (result !== 'ok') {
    return { error: messageFor(result, sessionDate, slot) }
  }

  const eventTitle = String(formData.get('eventTitle') ?? '')
  const { ok } = await sendRegistrationEmail(
    validated.input.email,
    registrationEmail({
      eventTitle,
      sessionDate,
      slot,
      firstName: validated.input.firstName,
    }),
  )
  if (!ok) {
    // Deliberately non-fatal. Losing a real booking because a mailer
    // hiccuped is worse than a missing email, and the on-screen
    // confirmation below already carries the date. While Resend is on its
    // sandbox sender this will be the normal case, not the exception.
    console.error('registration confirmation email failed for a registration that succeeded')
  }

  if (slug) revalidatePath(`/agenda/${slug}`)
  return { confirmed: messageFor('ok', sessionDate, slot) }
}
```

- [ ] **Step 10: Verify the gate**

Run: `npm test && npm run lint && npm run typecheck && npm run build`
Expected: all pass.

- [ ] **Step 11: Commit**

```bash
git add lib/registration-input.ts lib/registration-email.ts "app/(public)/(vie-de-la-compagnie)/agenda/registration-actions.ts" tests/unit/registration-validation.test.ts tests/unit/registration-email.test.ts
git commit -m "feat: validate, record and confirm an external registration"
```

---

## Task 4: The public block and form

**Files:**
- Create: `lib/public-sessions.ts`
- Create: `components/agenda/PublicRegistration.tsx`
- Modify: `app/(public)/(vie-de-la-compagnie)/agenda/[slug]/page.tsx`
- Create: `tests/unit/public-registration.test.tsx`

**Interfaces:**
- Consumes: `list_public_sessions` (Task 1); `registerForSession` (Task 3); `formatSessionDate`, `SLOT_LABELS`, `type Slot` from `lib/sessions.ts`.
- Produces:
  - `type PublicSession = { id: string; sessionDate: string; slot: Slot; note: string; placesRestantes: number }`
  - `async function loadPublicSessions(eventId: string): Promise<PublicSession[]>`
  - `function PublicRegistration({ sessions, eventSlug, eventTitle }: { sessions: PublicSession[]; eventSlug: string; eventTitle: string })`

- [ ] **Step 1: Write the failing component test**

Create `tests/unit/public-registration.test.tsx`:

```tsx
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { PublicRegistration } from '@/components/agenda/PublicRegistration'
import type { PublicSession } from '@/lib/public-sessions'

function session(overrides: Partial<PublicSession> = {}): PublicSession {
  return {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    sessionDate: '2026-05-16',
    slot: 'matin',
    note: '',
    placesRestantes: 4,
    ...overrides,
  }
}

function render(sessions: PublicSession[]) {
  return renderToStaticMarkup(
    <PublicRegistration
      sessions={sessions}
      eventSlug="prix-general"
      eventTitle="Prix général"
    />,
  )
}

describe('PublicRegistration', () => {
  it('renders nothing when no session is open', () => {
    // An event with no public session — every gardening permanence — must be
    // untouched.
    expect(render([])).toBe('')
  })

  it('shows the date in French with the slot', () => {
    const html = render([session()])
    expect(html).toContain('samedi 16 mai 2026')
    expect(html).toContain('Matin')
  })

  it('states the places remaining', () => {
    expect(render([session({ placesRestantes: 4 })])).toContain('4 places')
  })

  it('says complet and offers no form when the places are gone', () => {
    const html = render([session({ placesRestantes: 0 })])
    expect(html).toContain('Complet')
    expect(html).not.toContain('name="firstName"')
  })

  it('carries every field the registration needs', () => {
    const html = render([session()])
    for (const field of ['firstName', 'lastName', 'email', 'phone', 'club']) {
      expect(html).toContain(`name="${field}"`)
    }
  })

  it('carries the hidden fields the action keys on', () => {
    // Dropping one of these turns every submission into "Demi-journée
    // inconnue." with no test failing anywhere else.
    const html = render([session()])
    expect(html).toContain('name="sessionId"')
    expect(html).toContain('name="slug"')
    expect(html).toContain('name="sessionDate"')
    expect(html).toContain('name="slot"')
    expect(html).toContain('name="eventTitle"')
  })

  it('carries the honeypot', () => {
    expect(render([session()])).toContain('name="site"')
  })

  it('shows the note when the board wrote one', () => {
    expect(render([session({ note: 'accueil au pas de tir' })])).toContain(
      'accueil au pas de tir',
    )
  })

  it('tells the visitor what their details are used for', () => {
    expect(render([session()])).toContain('supprimées')
  })

  it('uses no brass label on the parchment-2 surface', () => {
    const html = render([session()])
    expect(html).not.toContain('text-laiton')
    expect(html).not.toContain('hover:text-laiton')
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- tests/unit/public-registration.test.tsx`
Expected: FAIL — unresolved import.

- [ ] **Step 3: Write the data layer**

Create `lib/public-sessions.ts`:

```ts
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
export async function loadPublicSessions(eventId: string): Promise<PublicSession[]> {
  const supabase = await createServerClient()

  const { data, error } = await supabase.rpc('list_public_sessions', {
    p_event_id: eventId,
  })

  if (error) {
    // An outage must not offer a form that cannot work. Returning nothing
    // hides the block, which is honest: we cannot say how many places are
    // left, so we must not invite anyone to take one.
    console.error(`loadPublicSessions failed for event "${eventId}":`, error)
    return []
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    sessionDate: row.session_date,
    slot: row.slot as Slot,
    note: row.note,
    placesRestantes: row.places_restantes,
  }))
}
```

- [ ] **Step 4: Write the block**

Create `components/agenda/PublicRegistration.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { formatSessionDate, SLOT_LABELS } from '@/lib/sessions'
import type { PublicSession } from '@/lib/public-sessions'
import { registerForSession } from '@/app/(public)/(vie-de-la-compagnie)/agenda/registration-actions'

type FormState = { error?: string; confirmed?: string }

/**
 * A client component because each form needs its own result message, and a
 * server component cannot read a server action's return value. Same pattern
 * as components/admin/RosterEditor.tsx and components/contact/ContactForm.tsx.
 */
function RegistrationForm({
  session,
  eventSlug,
  eventTitle,
}: {
  session: PublicSession
  eventSlug: string
  eventTitle: string
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => (await registerForSession(formData)) ?? {},
    {},
  )

  if (state.confirmed) {
    return <p className="mt-3 text-foret">{state.confirmed}</p>
  }

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-3">
      <input type="hidden" name="sessionId" value={session.id} />
      <input type="hidden" name="slug" value={eventSlug} />
      <input type="hidden" name="sessionDate" value={session.sessionDate} />
      <input type="hidden" name="slot" value={session.slot} />
      <input type="hidden" name="eventTitle" value={eventTitle} />

      {/* Honeypot: hidden from sighted and keyboard users, present in the
          DOM for automated form-fillers. Left blank by a human. */}
      <div className="h-0 w-0 overflow-hidden" aria-hidden="true">
        <label htmlFor={`site-${session.id}`}>Ne pas remplir ce champ</label>
        <input type="text" id={`site-${session.id}`} name="site" tabIndex={-1} autoComplete="off" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Prénom</span>
          <input
            name="firstName"
            type="text"
            required
            maxLength={120}
            className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Nom</span>
          <input
            name="lastName"
            type="text"
            required
            maxLength={120}
            className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Adresse e-mail</span>
          <input
            name="email"
            type="email"
            required
            maxLength={120}
            className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Téléphone</span>
          <input
            name="phone"
            type="tel"
            required
            maxLength={120}
            className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
          />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="label-caps text-foret">Compagnie / club</span>
          <input
            name="club"
            type="text"
            required
            maxLength={120}
            className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
          />
        </label>
      </div>

      <button
        type="submit"
        disabled={pending}
        className="label-caps inline-block self-start rounded-sm border border-foret px-4 py-2 font-semibold text-foret transition-colors hover:bg-foret hover:text-parchemin"
      >
        {pending ? 'Envoi…' : 'Je m’inscris'}
      </button>

      {state.error && (
        <p role="alert" className="text-alerte">
          {state.error}
        </p>
      )}
    </form>
  )
}

/**
 * Renders nothing when no session is open to the public — so an event whose
 * permanences are internal (the club's range gardening, for instance) is
 * untouched by this cycle.
 */
export function PublicRegistration({
  sessions,
  eventSlug,
  eventTitle,
}: {
  sessions: PublicSession[]
  eventSlug: string
  eventTitle: string
}) {
  if (sessions.length === 0) return null

  return (
    <section className="mt-10" aria-labelledby="inscription">
      <h2 id="inscription" className="mt-0 mb-2 text-2xl">
        Inscription
      </h2>
      <p className="mb-6 text-secondaire">
        Archers d’autres compagnies : inscrivez-vous à une demi-journée.
      </p>

      <ul className="list-none space-y-4 pl-0 [&>li]:mb-0">
        {sessions.map((session) => {
          const full = session.placesRestantes <= 0

          return (
            <li key={session.id} className="rounded-sm bg-parchemin-2 p-4">
              <p className="font-semibold text-foret">
                {formatSessionDate(session.sessionDate)} — {SLOT_LABELS[session.slot]}
              </p>

              {session.note && <p className="mt-1 text-secondaire">{session.note}</p>}

              <p className="mt-1 text-secondaire">
                {full
                  ? 'Complet'
                  : `${session.placesRestantes} place${session.placesRestantes > 1 ? 's' : ''} restante${session.placesRestantes > 1 ? 's' : ''}`}
              </p>

              {!full && (
                <RegistrationForm
                  session={session}
                  eventSlug={eventSlug}
                  eventTitle={eventTitle}
                />
              )}
            </li>
          )
        })}
      </ul>

      <p className="mt-4 text-secondaire">
        Vos coordonnées servent uniquement à l’organisation de cet événement et
        sont supprimées après celui-ci.
      </p>
    </section>
  )
}
```

- [ ] **Step 5: Run the component test**

Run: `npm test -- tests/unit/public-registration.test.tsx`
Expected: PASS. The apostrophe in `Je m’inscris` is U+2019 — match the existing strings in `components/agenda/Permanences.tsx` exactly.

- [ ] **Step 6: Wire it into the event page**

Modify `app/(public)/(vie-de-la-compagnie)/agenda/[slug]/page.tsx`. Read the file first. Add the imports:

```tsx
import { loadPublicSessions } from '@/lib/public-sessions'
import { PublicRegistration } from '@/components/agenda/PublicRegistration'
```

After the existing `loadRoster` call, add:

```tsx
  // Called for everyone, including anonymous visitors: execute on
  // list_public_sessions is granted to anon, and it returns only counts.
  const publicSessions = await loadPublicSessions(event.id)
```

And after the `<Permanences … />` element:

```tsx
      <PublicRegistration
        sessions={publicSessions}
        eventSlug={event.slug}
        eventTitle={event.title}
      />
```

- [ ] **Step 7: Verify the gate and the anonymous path**

Run: `npm test && npm run lint && npm run typecheck && npm run build`
Expected: all pass, route table unchanged.

Then start the dev server and open an event with **no** public session **while signed out**. The page must look exactly as it did before this task — no `Inscription` heading. Report what you saw.

- [ ] **Step 8: Commit**

```bash
git add lib/public-sessions.ts components/agenda/PublicRegistration.tsx tests/unit/public-registration.test.tsx "app/(public)/(vie-de-la-compagnie)/agenda/[slug]/page.tsx"
git commit -m "feat: let visiting archers register for a public half-day"
```

---

## Task 5: Publisher controls and the members' count

**Files:**
- Modify: `lib/rosters.ts`
- Modify: `app/admin/agenda/permanences-actions.ts`
- Modify: `components/admin/RosterEditor.tsx`
- Modify: `components/agenda/Permanences.tsx`
- Create: `components/admin/RegistrantList.tsx`
- Modify: `tests/unit/permanences.test.tsx`
- Modify: `tests/unit/roster-editor.test.tsx`

**Interfaces:**
- Consumes: `list_event_sessions`'s three new columns and `list_session_registrations` (Task 1).
- Produces: `RosterSession` gains `publicRegistration: boolean`, `publicCapacity: number`, `registrationCount: number`; `type Registrant = { id: string; firstName: string; lastName: string; email: string; phone: string; club: string; createdAt: string }`; action `deleteRegistration(formData: FormData)`.

- [ ] **Step 1: Widen the roster type**

In `lib/rosters.ts`, add to `RosterSession`:

```ts
  publicRegistration: boolean
  publicCapacity: number
  registrationCount: number
```

and to the mapping in `loadRoster`:

```ts
    publicRegistration: row.public_registration,
    publicCapacity: row.public_capacity,
    registrationCount: row.registration_count,
```

- [ ] **Step 2: Extend `updateSession` to save the two new fields**

In `app/admin/agenda/permanences-actions.ts`, inside `updateSession`, after the existing `note` line:

```ts
  const publicRegistration = formData.get('publicRegistration') === 'on'
  const publicCapacity = parseTarget(formData.get('publicCapacity'))
```

then extend the validation and the update:

```ts
  if (!Number.isInteger(publicCapacity) || publicCapacity < 0) {
    return { error: 'Le nombre de places doit être un entier positif.' }
  }

  const { error } = await supabase
    .from('event_sessions')
    .update({
      target,
      note,
      public_registration: publicRegistration,
      public_capacity: publicCapacity,
    })
    .eq('id', sessionId)
```

**Note `parseTarget` returns 1 for an absent or blank field.** That is right for `target` and wrong here: a blank `Places` box should mean zero places, not one. Add a sibling in `lib/sessions.ts` and use it:

```ts
/**
 * Like parseTarget, but an absent or blank field means 0.
 *
 * A blank "Personnes" box means "I did not answer", and 1 is the safe
 * reading. A blank "Places" box means "no public places", and defaulting it
 * to 1 would open a session to the public by accident. Whitespace is
 * trimmed for the same reason parseTarget trims it: Number(' ') is 0, which
 * would be right here by luck rather than by intent.
 */
export function parsePlaces(raw: FormDataEntryValue | null): number {
  if (raw === null) return 0
  const str = String(raw).trim()
  return str === '' ? 0 : Number(str)
}
```

Add unit tests for `parsePlaces` alongside `parseTarget`'s in `tests/unit/sessions.test.ts`, covering `null`, `''`, `' '`, `'0'`, `'12'`.

- [ ] **Step 3: Add the delete action**

Append to `app/admin/agenda/permanences-actions.ts`:

```ts
/** A visiting archer who phones to cancel is removed here; their place returns to the pool. */
export async function deleteRegistration(formData: FormData) {
  const supabase = await createServerClient()

  const registrationId = String(formData.get('registrationId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  if (!registrationId) return { error: 'Inscription inconnue.' }

  // An RPC, not a direct .delete(). Task 1 established that `authenticated`
  // holds NO grant at all on session_registrations — the table is reachable
  // only through security-definer functions, so that a publisher's PostgREST
  // session cannot read every visiting archer's name, email and phone across
  // every session. A `.delete()` here would fail with permission denied.
  //
  // (The first draft of this plan kept a direct delete behind a publisher
  // DELETE policy with no SELECT policy. That silently deletes ZERO rows: a
  // SELECT *policy*, not merely the grant, is required for the row scan a
  // DELETE's WHERE performs. Verified at the raw-SQL level, below PostgREST.)
  //
  // cancel_registration checks is_publisher() itself, so there is no
  // membership check here — the same stance as every other action in this
  // file.
  const { data, error } = await supabase.rpc('cancel_registration', {
    p_registration_id: registrationId,
  })

  if (error) {
    console.error('deleteRegistration failed:', error)
    return { error: 'Suppression impossible.' }
  }

  // false means either "not a publisher" or "no such row". Both are the same
  // answer to the caller, deliberately: a non-publisher must not learn
  // whether a registration id exists.
  if (data !== true) {
    return { error: 'Suppression impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}
```

- [ ] **Step 4: Write the registrant list component**

Create `components/admin/RegistrantList.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { deleteRegistration } from '@/app/admin/agenda/permanences-actions'

export type Registrant = {
  id: string
  firstName: string
  lastName: string
  email: string
  phone: string
  club: string
  createdAt: string
}

type FormState = { error?: string | null }

function RemoveRegistrantForm({
  registrant,
  eventId,
  eventSlug,
}: {
  registrant: Registrant
  eventId: string
  eventSlug: string
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => (await deleteRegistration(formData)) ?? {},
    {},
  )

  return (
    <form action={formAction} className="inline">
      <input type="hidden" name="registrationId" value={registrant.id} />
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="slug" value={eventSlug} />
      <button
        type="submit"
        disabled={pending}
        aria-label={`Retirer ${registrant.firstName} ${registrant.lastName}`}
        className="text-sauge"
      >
        ×
      </button>
      {state.error && (
        <span role="alert" className="text-alerte">
          {state.error}
        </span>
      )}
    </form>
  )
}

export function RegistrantList({
  registrants,
  eventId,
  eventSlug,
}: {
  registrants: Registrant[]
  eventId: string
  eventSlug: string
}) {
  if (registrants.length === 0) {
    return <p className="mt-2 text-secondaire">Aucune inscription externe.</p>
  }

  return (
    <ul className="mt-2 list-none space-y-1 pl-0">
      {registrants.map((registrant) => (
        <li key={registrant.id}>
          {registrant.firstName} {registrant.lastName} — {registrant.club} —{' '}
          {registrant.email} — {registrant.phone}{' '}
          <RemoveRegistrantForm
            registrant={registrant}
            eventId={eventId}
            eventSlug={eventSlug}
          />
        </li>
      ))}
    </ul>
  )
}
```

- [ ] **Step 5: Add the checkbox, the places field and the list to the admin screen**

In `components/admin/RosterEditor.tsx`, inside the per-session `updateSession` form, after the note field:

```tsx
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="publicRegistration"
                  defaultChecked={session.publicRegistration}
                />
                <span className="label-caps text-foret">Ouvert au public</span>
              </label>
              <label className="block">
                <span className="label-caps block text-foret">Places</span>
                <input
                  type="number"
                  name="publicCapacity"
                  min={0}
                  defaultValue={session.publicCapacity}
                  className="mt-1 w-20 rounded-sm border p-2"
                />
              </label>
```

and immediately below that form, a warning and the list:

```tsx
            <p className="mt-2 text-secondaire">
              Ouvrir au public rend la note de cette demi-journée visible par
              tout le monde.
            </p>

            {session.publicRegistration && (
              <>
                <p className="mt-3 label-caps text-foret">
                  Inscriptions externes — {session.registrationCount}/{session.publicCapacity}
                </p>
                <RegistrantList
                  registrants={registrants[session.id] ?? []}
                  eventId={eventId}
                  eventSlug={eventSlug}
                />
              </>
            )}
```

`RosterEditor` gains a `registrants: Record<string, Registrant[]>` prop. Import `RegistrantList` and its `Registrant` type into both files.

In `app/admin/agenda/[id]/permanences/page.tsx`, after the existing `loadRoster` / `list_directory` `Promise.all`, build that map:

```tsx
  // Only the open sessions: a members-only permanence has no registrants and
  // asking for them would be a round-trip per gardening session.
  const openSessions = sessions.filter((session) => session.publicRegistration)

  const registrantEntries = await Promise.all(
    openSessions.map(async (session) => {
      const { data, error } = await supabase.rpc('list_session_registrations', {
        p_session_id: session.id,
      })
      if (error) {
        // One session's list failing must not empty the whole screen.
        console.error(`list_session_registrations failed for "${session.id}":`, error)
        return [session.id, [] as Registrant[]] as const
      }
      return [
        session.id,
        (data ?? []).map((row) => ({
          id: row.id,
          firstName: row.first_name,
          lastName: row.last_name,
          email: row.email,
          phone: row.phone,
          club: row.club,
          createdAt: row.created_at,
        })),
      ] as const
    }),
  )

  const registrants = Object.fromEntries(registrantEntries)
```

and pass `registrants={registrants}` to `<RosterEditor …>`.

- [ ] **Step 6: Add the members' count line**

In `components/agenda/Permanences.tsx`, inside the session `<li>`, after the existing member count paragraph:

```tsx
                {session.publicRegistration && (
                  <p className="mt-1 text-secondaire">
                    {session.registrationCount} archer
                    {session.registrationCount > 1 ? 's' : ''} inscrit
                    {session.registrationCount > 1 ? 's' : ''}
                  </p>
                )}
```

A count, never a list: the whole membership does not need the contact details of visiting archers who never agreed to that.

- [ ] **Step 7: Extend the two component tests**

In `tests/unit/permanences.test.tsx`, add the three new fields to the `session()` fixture (`publicRegistration: false`, `publicCapacity: 0`, `registrationCount: 0`) and add:

```tsx
  it('says nothing about external registration on a members-only session', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).not.toContain('archer')
  })

  it('shows a count, and no detail, when the session is open to the public', () => {
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[session({ publicRegistration: true, publicCapacity: 12, registrationCount: 3 })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).toContain('3 archers inscrits')
  })
```

In `tests/unit/roster-editor.test.tsx`, add the three fields to its fixture and assert the new hidden and named fields appear — `name="publicRegistration"`, `name="publicCapacity"`, and, for a public session with a registrant, `name="registrationId"`. Follow that file's existing occurrence-counting style.

- [ ] **Step 8: Verify the gate**

Run: `npm test && npm run lint && npm run typecheck && npm run build`
Expected: all pass.

Then, signed in as a publisher, open an event's permanences screen: tick `Ouvert au public`, set places, save, and confirm the value persists after a reload. Report what you saw.

- [ ] **Step 9: Commit**

```bash
git add lib/rosters.ts lib/sessions.ts app/admin/agenda/permanences-actions.ts components/admin/RosterEditor.tsx components/admin/RegistrantList.tsx components/agenda/Permanences.tsx "app/admin/agenda/[id]/permanences/page.tsx" tests/unit/permanences.test.tsx tests/unit/roster-editor.test.tsx tests/unit/sessions.test.ts
git commit -m "feat: manage public places and registrants from the admin screen"
```

---

## Task 6: End to end

**Files:**
- Create: `tests/e2e/inscription-externe.spec.ts`

**Interfaces:**
- Consumes: everything from Tasks 1–5.

- [ ] **Step 1: Read the files this spec is modelled on**

Read `tests/e2e/fixtures.ts` and `tests/e2e/permanences.spec.ts` in full, and take every helper name, arity and pattern from those files rather than from this plan. Cycle 4's three plan defects were all test scaffolding written from memory of a file; cycle 5 avoided repeating them by reading first.

- [ ] **Step 2: Write the spec**

Create `tests/e2e/inscription-externe.spec.ts`, seeding one public event with two sessions — one open to the public with 2 places, one left at the defaults — and covering:

1. **An anonymous visitor registers.** Open `/agenda/<slug>` signed out, fill prénom, nom, email, téléphone, club on the open session, submit, and assert the confirmation names the date in French (`samedi …`) and the slot.
2. **The same email twice is refused.** Submit again with the same address in different capitalisation; assert the "déjà inscrit" message.
3. **A session left at the defaults offers no form.** Assert the closed session's date does not appear under the `Inscription` heading, and that there is no second registration form. **This is the guard for the club's range-gardening permanences.**
4. **Places run out.** Register a second, distinct archer; assert the session then shows `Complet` and no form.
5. **The leak test.** Signed out, assert the page contains no member display name and no `Permanences` heading — asserting against the seeded names as local constants, not against any shared list other specs depend on.
6. **A publisher sees the registrant.** Signed in as a publisher, open `/admin/agenda/<id>/permanences` and assert the archer's email and club appear.

Every seeded string carries a unique stamp, as `permanences.spec.ts` does.

- [ ] **Step 3: Write the teardown**

An `afterAll` that deletes the event (sessions and registrations cascade) and every user it created. `tests/e2e/gallery.spec.ts` still lacks one, which is why the local suite fails on its second run — do not add a second instance of that debt.

- [ ] **Step 4: Run it**

Run: `npx supabase db reset && npm run test:e2e -- inscription-externe`
Expected: PASS.

- [ ] **Step 5: Prove the teardown**

Run: `npm run test:e2e -- inscription-externe` again, **without** a reset.
Expected: PASS. A failure means the teardown is incomplete — fix it rather than reporting green after a reset.

- [ ] **Step 6: Mutation check — the public form on a closed session**

In `supabase/migrations/0011_external_registration.sql`, remove `and s.public_registration` from `list_public_sessions`'s WHERE, then `npx supabase db reset`.

Run: `npm run test:e2e -- inscription-externe`
Expected: assertion 3 FAILS — the gardening session now offers a public form.

Record which assertion actually went red. Restore, reset, confirm green, and verify with `git diff` that nothing remains.

- [ ] **Step 7: Full suite**

Run: `npx supabase db reset && npm test && npm run test:e2e && npm run lint && npm run typecheck && npm run build`
Expected: all pass. Report the unit/RLS and e2e counts.

- [ ] **Step 8: Commit**

```bash
git add tests/e2e/inscription-externe.spec.ts
git commit -m "test: cover external registration end to end"
```

---

## After the plan

One documentation commit before finishing the branch:

- `docs/HANDOFF.md` — add migration `0011` to the outstanding list beside `0010`; add the four club questions from spec §10 (how many archers per half-day, whether visiting archers pay, what the confirmation email should say, how long details may be kept); add a cycle-6 verification block; and record the **retention instruction**: registrations cascade from their event, so deleting a past event is what erases visiting archers' details, and the board should do it after each season.
- `.superpowers/PROJECT-CONTEXT.md` — a §13 for cycle 6 following §12's shape.

**Both `0010` and `0011` will be outstanding on production.** State in HANDOFF that they must be pushed in order and before the code that needs them.
