# Permanences — Session Rosters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the prix général a members-only duty roster — half-day sessions beneath an event, which approved members sign themselves up for and the board adjusts.

**Architecture:** Two new tables (`event_sessions`, `session_signups`) whose access rules are entirely RLS policies, read through one `security definer` function following `list_directory()`'s precedent. The only interesting logic — expanding a date range into half-days — is a pure function in `lib/sessions.ts` with no database and no clock. The member surface is a block on the existing event page; the admin surface is a new screen under the existing event editor.

**Tech Stack:** Next.js 16.2.12 (App Router, async `params`), React 19.2.4, Supabase/Postgres with RLS, Tailwind 4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-08-08-session-rosters-design.md`

## Global Constraints

- **The club is real. Never invent a date, a time, a price, a person's name, or a number of people.** Where the club has not confirmed a value, the schema default stands in and the screen marks it as a placeholder.
- All user-facing copy is **French**. Slot labels are exactly `Matin` and `Après-midi`.
- **Access control lives in Postgres and is never re-checked in application code.** No `.eq('status', …)`, no `is_publisher()` call guarding a render. A caller who may not see a row gets no row.
- `session_date` is a Postgres `date`. **No code in this cycle may call `parisParts`, `formatParisWhen`, or anything else from `lib/paris-time.ts` on a session.** A half-day is not an instant.
- The member's identity in a signup comes from `auth.uid()` / `user.id`, **never from a form field**.
- Tailwind: named tokens only (`text-foret`, `bg-parchemin-2`, `text-sauge`, …). No arbitrary colour values.
- Contrast: small text needs 4.5:1 against its background. `--laiton` on `--parchemin-2` is **2.95:1** — never use `text-laiton` or `hover:text-laiton` for a label on a `parchemin-2` surface. `--sauge` on `--parchemin-2` is 4.99:1 and is the correct hover colour there. `tests/unit/contrast.test.ts` enforces the palette.
- A state must never be communicated by colour alone; an understaffed session carries text.
- Test commands: `npm test` (Vitest, unit + RLS), `npm run test:e2e` (Playwright), `npm run lint`, `npm run typecheck`, `npm run build`. **There is no `npm run test:unit`.**
- A single Vitest file runs as `npm test -- tests/rls/sessions.test.ts`.
- Applying a migration locally is `npx supabase db reset`. Regenerating DB types is `npm run types:db`.

## Two deliberate deviations

**1. Server actions do not live under the `[slug]` / `[id]` directories.** The repo's convention is an `actions.ts` beside its route, and components import it (`@/app/admin/agenda/actions`, `@/app/(public)/connexion/actions`). Route-group segments in an import path are proven here; a **dynamic** segment in an import path is used nowhere in this codebase. So the two action files sit one level up, at `app/(public)/(vie-de-la-compagnie)/agenda/roster-actions.ts` and `app/admin/agenda/permanences-actions.ts`. Same convention, no bracketed module specifier.

**2. Task 5 specifies its end-to-end assertions in prose, not as literal code.** Every other test in this plan is written out in full. The exception is deliberate: all three of cycle 4's plan defects were test scaffolding written from memory of a file — a script name that does not exist, a helper called with the wrong arity, and an assertion that would have failed unconditionally. `tests/e2e/fixtures.ts` is the file most likely to be misremembered, so Task 5's first step is to read it and `agenda.spec.ts`, and its assertions are enumerated precisely enough to review against. If you find this leaves real ambiguity, ask before writing.

---

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/0010_session_rosters.sql` | Tables, grants, policies, `list_event_sessions()` |
| `lib/sessions.ts` | Pure date-range → half-day expansion, slot labels, weekday parsing. No I/O |
| `lib/rosters.ts` | Reads the roster for one event through the RPC; returns the viewer's id alongside |
| `components/agenda/Permanences.tsx` | The members-only block on the public event page |
| `app/(public)/(vie-de-la-compagnie)/agenda/roster-actions.ts` | `joinSession`, `leaveSession` — a member acting on themselves |
| `app/admin/agenda/permanences-actions.ts` | Generate, edit, delete sessions; add/remove any member |
| `app/admin/agenda/[id]/permanences/page.tsx` | Admin roster screen |
| `components/admin/RosterEditor.tsx` | The admin screen's markup |
| `tests/rls/sessions.test.ts` | The persona matrix over both tables and the RPC |
| `tests/unit/sessions.test.ts` | `generateSessions` edge cases |
| `tests/unit/permanences.test.tsx` | The block's rendering rules |
| `tests/e2e/permanences.spec.ts` | Sign up, unsubscribe, and the signed-out leak test |

---

## Task 1: Migration, policies, and the RLS suite

**Files:**
- Create: `supabase/migrations/0010_session_rosters.sql`
- Create: `tests/rls/sessions.test.ts`
- Modify: `lib/supabase/types.ts` (regenerated, not hand-edited)

**Interfaces:**
- Consumes: nothing from earlier tasks. `public.events`, `public.profiles`, `public.is_approved_member()`, `public.is_publisher()` all exist as of migration 0009.
- Produces: tables `public.event_sessions` (`id`, `event_id`, `session_date`, `slot`, `target`, `note`, `created_at`) and `public.session_signups` (`session_id`, `profile_id`, `created_at`); function `public.list_event_sessions(p_event_id uuid)` returning `(id uuid, session_date date, slot text, target smallint, note text, member_ids uuid[], member_names text[])`.

- [ ] **Step 1: Write the failing RLS test**

Create `tests/rls/sessions.test.ts`:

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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- tests/rls/sessions.test.ts`
Expected: FAIL in `beforeAll` with a Postgres error along the lines of `relation "public.event_sessions" does not exist`.

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/0010_session_rosters.sql`:

```sql
-- Cycle 5. Permanences: half-day sessions beneath an event, and the
-- members-only roster over them. The prix général is the reason this
-- exists — one event spanning several weeks, each half-day needing members
-- present to welcome visiting archers.

-- A half-day, not an instant. session_date is a `date` on purpose: a
-- permanence has no timezone, which removes the DST question rather than
-- answering it. Nothing in this cycle may treat a session as a timestamp.
create table public.event_sessions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  session_date date not null,
  -- Two values, and no clock times: the club has not confirmed when a
  -- permanence starts or ends, and a start_time of 09:00 would be a lie the
  -- schema caused. `note` carries the truth once the board says so. Same
  -- reasoning as 0009's all_day.
  slot text not null check (slot in ('matin', 'apres_midi')),
  -- Soft. Nothing refuses the third volunteer on a target of two; an
  -- over-staffed half-day is not a problem worth an error message. The
  -- default of 1 is a placeholder until the club confirms the real number.
  target smallint not null default 1 check (target >= 0),
  note text not null default '',
  created_at timestamptz not null default now(),
  -- What makes the generator safe to re-run. Extending the prix général by a
  -- week must add the missing half-days and skip the rest; without this,
  -- regenerating would duplicate every existing session and its signups.
  unique (event_id, session_date, slot)
);

create index event_sessions_event_idx
  on public.event_sessions (event_id, session_date, slot);

-- A pure join. The composite primary key IS the "no double signup" rule:
-- not an application check, not a select-then-insert, so no race defeats it.
create table public.session_signups (
  session_id uuid not null references public.event_sessions on delete cascade,
  profile_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, profile_id)
);

alter table public.event_sessions enable row level security;
alter table public.session_signups enable row level security;

-- Grants first, so RLS is the second lock and not the only one. anon holds
-- nothing on either table: a roster is internal club organisation, and the
-- parent event being public must not leak into it.
revoke all on public.event_sessions from anon, authenticated;
revoke all on public.session_signups from anon, authenticated;
grant select, insert, update, delete on public.event_sessions to authenticated;
grant select, insert, delete on public.session_signups to authenticated;

-- event_sessions: members read, publishers write.
create policy "approved members read sessions"
  on public.event_sessions for select to authenticated
  using (public.is_approved_member());

create policy "publishers insert sessions"
  on public.event_sessions for insert to authenticated
  with check (public.is_publisher());

create policy "publishers update sessions"
  on public.event_sessions for update to authenticated
  using (public.is_publisher())
  with check (public.is_publisher());

create policy "publishers delete sessions"
  on public.event_sessions for delete to authenticated
  using (public.is_publisher());

-- session_signups. The load-bearing line of this cycle is the
-- `profile_id = auth.uid()` in the insert check: it is what makes "you may
-- only add yourself" true against a server action called directly, with no
-- page render and no button.
create policy "approved members read signups"
  on public.session_signups for select to authenticated
  using (public.is_approved_member());

create policy "a member signs only itself up"
  on public.session_signups for insert to authenticated
  with check (profile_id = auth.uid() and public.is_approved_member());

create policy "a member removes only its own signup"
  on public.session_signups for delete to authenticated
  using (profile_id = auth.uid());

-- The board's adjust power, as a policy rather than a code path. A member
-- calling the same server action is refused by Postgres, not by a UI check.
create policy "publishers sign anyone up"
  on public.session_signups for insert to authenticated
  with check (public.is_publisher());

create policy "publishers remove anyone"
  on public.session_signups for delete to authenticated
  using (public.is_publisher());

-- There is deliberately NO update policy on session_signups. The table is a
-- pure join; moving a row to another member is delete-then-insert, which the
-- policies above already govern. An update policy would be a third route to
-- the same state and a third thing to get wrong.

-- Reading the roster with names.
--
-- An authenticated member reads exactly one row of public.profiles: their
-- own (0004, "members read their own profile"). A member joining signups to
-- profiles directly would see their own name and null for everyone else, and
-- widening that policy would hand every member a read over the whole profile
-- table — the opposite of what 0008 was careful to build. So the projection
-- lives here, exactly as list_directory() does.
create function public.list_event_sessions(p_event_id uuid)
returns table (
  id uuid,
  session_date date,
  slot text,
  target smallint,
  note text,
  member_ids uuid[],
  member_names text[]
)
language sql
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
      array_agg(p.id order by p.display_name) filter (where p.id is not null),
      '{}'::uuid[]
    ),
    coalesce(
      array_agg(p.display_name order by p.display_name) filter (where p.id is not null),
      '{}'::text[]
    )
  from public.event_sessions s
  left join public.session_signups g on g.session_id = s.id
  left join public.profiles p on p.id = g.profile_id
  where s.event_id = p_event_id
    -- In the WHERE, not a guard clause that raises: a pending or suspended
    -- caller gets an empty set rather than an error. Same shape as
    -- list_directory() in 0008.
    and public.is_approved_member()
  group by s.id, s.session_date, s.slot, s.target, s.note
  -- Explicit, not `order by slot`. matin sorting before apres_midi is an
  -- accident of the alphabet that a future rename would silently reverse.
  order by s.session_date, case s.slot when 'matin' then 0 else 1 end;
$$;

-- Cycle 1's functions carry Postgres's default PUBLIC execute grant. Not
-- repeating that here.
revoke execute on function public.list_event_sessions(uuid) from public;
grant execute on function public.list_event_sessions(uuid) to authenticated;
```

- [ ] **Step 4: Apply the migration**

Run: `npx supabase db reset`
Expected: completes without error and replays all ten migrations.

- [ ] **Step 5: Regenerate the database types**

Run: `npm run types:db`
Expected: `lib/supabase/types.ts` gains `event_sessions`, `session_signups` and `list_event_sessions`. Do not hand-edit this file.

- [ ] **Step 6: Run the RLS suite to verify it passes**

Run: `npm test -- tests/rls/sessions.test.ts`
Expected: PASS, all cases.

- [ ] **Step 7: Mutation check — impersonation**

In `0010_session_rosters.sql`, change the insert policy to drop the identity check:

```sql
create policy "a member signs only itself up"
  on public.session_signups for insert to authenticated
  with check (public.is_approved_member());
```

Run: `npx supabase db reset && npm test -- tests/rls/sessions.test.ts`
Expected: `cannot sign another member up` FAILS.

**Record in your report which test actually went red, not which one this plan predicted.** Cycle 4's mutation broke a different persona's test than expected; the check was sound and the prediction was wrong.

Then restore the `profile_id = auth.uid() and` clause, run `npx supabase db reset && npm test -- tests/rls/sessions.test.ts`, and confirm green again.

- [ ] **Step 8: Mutation check — roster leak**

Change the session read policy to drop the membership gate:

```sql
create policy "approved members read sessions"
  on public.event_sessions for select to authenticated
  using (true);
```

Run: `npx supabase db reset && npm test -- tests/rls/sessions.test.ts`
Expected: a pending or suspended persona's `sees no session` case FAILS. Note which. (The anonymous cases will still pass — anon holds no grant on the table, so the grant, not the policy, is what stops them. That is the layering working, and worth stating in your report.)

Restore `public.is_approved_member()`, reset, and confirm green.

- [ ] **Step 9: Verify the tree is clean of both mutations**

Run: `git diff supabase/migrations/0010_session_rosters.sql`
Expected: no output — the file is back to Step 3's content and unstaged changes are gone.

- [ ] **Step 10: Commit**

```bash
git add supabase/migrations/0010_session_rosters.sql tests/rls/sessions.test.ts lib/supabase/types.ts
git commit -m "feat: add event sessions and their members-only roster"
```

---

## Task 2: The pure generator

**Files:**
- Create: `lib/sessions.ts`
- Create: `tests/unit/sessions.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type Slot = 'matin' | 'apres_midi'`
  - `type GeneratedSession = { sessionDate: string; slot: Slot }`
  - `const SLOT_LABELS: Record<Slot, string>` — `{ matin: 'Matin', apres_midi: 'Après-midi' }`
  - `function generateSessions(from: string, to: string, weekdays: number[], slots: Slot[]): GeneratedSession[]`
  - `function parseSlots(raw: FormDataEntryValue[]): Slot[]`
  - `function parseWeekdays(raw: FormDataEntryValue[]): number[]`
  - `function formatSessionDate(sessionDate: string): string` — `'2026-05-16'` → `'samedi 16 mai 2026'`

- [ ] **Step 1: Write the failing unit test**

Create `tests/unit/sessions.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  formatSessionDate,
  generateSessions,
  parseSlots,
  parseWeekdays,
  SLOT_LABELS,
} from '@/lib/sessions'

describe('generateSessions', () => {
  it('expands a single day into its chosen slots', () => {
    expect(generateSessions('2026-05-16', '2026-05-16', [6], ['matin', 'apres_midi'])).toEqual([
      { sessionDate: '2026-05-16', slot: 'matin' },
      { sessionDate: '2026-05-16', slot: 'apres_midi' },
    ])
  })

  it('crosses a month boundary without dropping or duplicating a day', () => {
    // Saturdays and Sundays, 30 May to 1 June 2026. 30 May is a Saturday,
    // 31 May a Sunday, 1 June a Monday and therefore excluded.
    expect(generateSessions('2026-05-30', '2026-06-01', [0, 6], ['matin'])).toEqual([
      { sessionDate: '2026-05-30', slot: 'matin' },
      { sessionDate: '2026-05-31', slot: 'matin' },
    ])
  })

  it('returns nothing when the chosen weekday never occurs in the range', () => {
    // 18-20 May 2026 are Monday to Wednesday; 0 is Sunday.
    expect(generateSessions('2026-05-18', '2026-05-20', [0], ['matin'])).toEqual([])
  })

  it('includes the end date — the range is inclusive', () => {
    expect(generateSessions('2026-05-16', '2026-05-17', [0, 6], ['matin'])).toEqual([
      { sessionDate: '2026-05-16', slot: 'matin' },
      { sessionDate: '2026-05-17', slot: 'matin' },
    ])
  })

  it('crosses the spring DST change without losing a day', () => {
    // France moves to summer time on 29 March 2026. A date-only generator
    // must not care, and this test is what proves it does not: an
    // implementation built on local-time Date arithmetic drops or repeats
    // 29 March here.
    expect(generateSessions('2026-03-28', '2026-03-30', [0, 1, 6], ['matin'])).toEqual([
      { sessionDate: '2026-03-28', slot: 'matin' },
      { sessionDate: '2026-03-29', slot: 'matin' },
      { sessionDate: '2026-03-30', slot: 'matin' },
    ])
  })

  it('returns nothing for an empty weekday selection', () => {
    expect(generateSessions('2026-05-16', '2026-05-20', [], ['matin'])).toEqual([])
  })

  it('returns nothing for an empty slot selection', () => {
    expect(generateSessions('2026-05-16', '2026-05-20', [6], [])).toEqual([])
  })

  it('returns nothing when the end date precedes the start', () => {
    // Not a throw: the admin form is where that becomes a message. A pure
    // function returning nothing for an empty range is the honest answer.
    expect(generateSessions('2026-05-20', '2026-05-16', [6], ['matin'])).toEqual([])
  })

  it('orders slots matin before apres_midi regardless of input order', () => {
    expect(generateSessions('2026-05-16', '2026-05-16', [6], ['apres_midi', 'matin'])).toEqual([
      { sessionDate: '2026-05-16', slot: 'matin' },
      { sessionDate: '2026-05-16', slot: 'apres_midi' },
    ])
  })
})

describe('parseSlots', () => {
  it('keeps only recognised slots', () => {
    expect(parseSlots(['matin', 'soir', 'apres_midi'])).toEqual(['matin', 'apres_midi'])
  })

  it('drops duplicates', () => {
    expect(parseSlots(['matin', 'matin'])).toEqual(['matin'])
  })

  it('returns an empty array for nothing recognisable', () => {
    expect(parseSlots(['nuit'])).toEqual([])
  })
})

describe('parseWeekdays', () => {
  it('keeps only 0 to 6', () => {
    expect(parseWeekdays(['0', '6', '7', '-1', 'samedi'])).toEqual([0, 6])
  })

  it('drops duplicates', () => {
    expect(parseWeekdays(['6', '6'])).toEqual([6])
  })
})

describe('formatSessionDate', () => {
  it('reads as French, with the weekday', () => {
    expect(formatSessionDate('2026-05-16')).toBe('samedi 16 mai 2026')
  })

  it('is unaffected by the DST boundary', () => {
    expect(formatSessionDate('2026-03-29')).toBe('dimanche 29 mars 2026')
  })
})

describe('SLOT_LABELS', () => {
  it('is the club’s French wording', () => {
    expect(SLOT_LABELS.matin).toBe('Matin')
    expect(SLOT_LABELS.apres_midi).toBe('Après-midi')
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- tests/unit/sessions.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/sessions"`.

- [ ] **Step 3: Write the implementation**

Create `lib/sessions.ts`:

```ts
/**
 * Half-day sessions beneath an event — the prix général's permanences.
 *
 * Everything here is pure: no database, no clock, no Date.now(). A session
 * is a DATE and a half-day, never an instant, so nothing in this file may
 * reach for lib/paris-time.ts. All arithmetic runs in UTC because UTC has no
 * DST, which makes "add one day" mean exactly that on every day of the year.
 */

export type Slot = 'matin' | 'apres_midi'

export type GeneratedSession = {
  /** 'YYYY-MM-DD' */
  sessionDate: string
  slot: Slot
}

export const SLOT_LABELS: Record<Slot, string> = {
  matin: 'Matin',
  apres_midi: 'Après-midi',
}

/** matin always before apres_midi, whatever order the caller supplied. */
const SLOT_ORDER: Slot[] = ['matin', 'apres_midi']

const DAY_MS = 86_400_000
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** 'YYYY-MM-DD' → epoch ms at UTC midnight, or null if unparseable. */
function utcMidnight(iso: string): number | null {
  if (!ISO_DATE.test(iso)) return null
  const ms = Date.parse(`${iso}T00:00:00Z`)
  return Number.isNaN(ms) ? null : ms
}

/** epoch ms → 'YYYY-MM-DD', read back in UTC. */
function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/**
 * Every (date, slot) pair in the inclusive range that falls on one of the
 * chosen weekdays (0 = Sunday … 6 = Saturday).
 *
 * An empty selection, an unparseable date, or an end before the start all
 * yield an empty array rather than a throw. The admin form is where an
 * impossible range becomes a message to a human; here it is simply a range
 * containing nothing.
 */
export function generateSessions(
  from: string,
  to: string,
  weekdays: number[],
  slots: Slot[],
): GeneratedSession[] {
  const start = utcMidnight(from)
  const end = utcMidnight(to)
  if (start === null || end === null || end < start) return []

  const wanted = new Set(weekdays)
  const orderedSlots = SLOT_ORDER.filter((slot) => slots.includes(slot))
  if (wanted.size === 0 || orderedSlots.length === 0) return []

  const out: GeneratedSession[] = []
  for (let ms = start; ms <= end; ms += DAY_MS) {
    if (!wanted.has(new Date(ms).getUTCDay())) continue
    const sessionDate = isoDate(ms)
    for (const slot of orderedSlots) {
      out.push({ sessionDate, slot })
    }
  }
  return out
}

/** Form input is whatever the caller sent. Keep the recognised, drop the rest. */
export function parseSlots(raw: FormDataEntryValue[]): Slot[] {
  const seen = raw.map(String)
  return SLOT_ORDER.filter((slot) => seen.includes(slot))
}

export function parseWeekdays(raw: FormDataEntryValue[]): number[] {
  const out: number[] = []
  for (const value of raw) {
    const day = Number(String(value))
    if (Number.isInteger(day) && day >= 0 && day <= 6 && !out.includes(day)) {
      out.push(day)
    }
  }
  return out
}

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  // The date carries no timezone, so it is read back in the one it was
  // built in. Without this the formatter uses the host's zone and a date
  // west of Greenwich renders as the day before.
  timeZone: 'UTC',
})

/** '2026-05-16' → 'samedi 16 mai 2026'. */
export function formatSessionDate(sessionDate: string): string {
  const ms = utcMidnight(sessionDate)
  if (ms === null) return sessionDate
  return DATE_FORMAT.format(new Date(ms))
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/unit/sessions.test.ts`
Expected: PASS.

If `formatSessionDate` disagrees with the expected string, **read the actual output and fix the test to match Node's `fr-FR` formatting rather than forcing the implementation** — the assertion is about the date being right and French, not about a particular spacing. Report any adjustment you make.

- [ ] **Step 5: Mutation check — the DST case**

Temporarily replace the loop's advance with local-time arithmetic:

```ts
for (let ms = start; ms <= end; ms = new Date(ms).setHours(24, 0, 0, 0)) {
```

Run: `npm test -- tests/unit/sessions.test.ts` with `TZ=Europe/Paris npm test -- tests/unit/sessions.test.ts`
Expected: the DST case FAILS. If it passes, the DST test is not doing its job — say so in your report rather than moving on. Restore the UTC arithmetic and confirm green.

- [ ] **Step 6: Commit**

```bash
git add lib/sessions.ts tests/unit/sessions.test.ts
git commit -m "feat: add the pure half-day session generator"
```

---

## Task 3: The members-only block on the event page

**Files:**
- Create: `lib/rosters.ts`
- Create: `components/agenda/Permanences.tsx`
- Create: `app/(public)/(vie-de-la-compagnie)/agenda/roster-actions.ts`
- Modify: `app/(public)/(vie-de-la-compagnie)/agenda/[slug]/page.tsx`
- Create: `tests/unit/permanences.test.tsx`

**Interfaces:**
- Consumes: `SLOT_LABELS`, `formatSessionDate`, `type Slot` from `lib/sessions.ts` (Task 2). `public.list_event_sessions(p_event_id uuid)` from Task 1. `getEvent(slug)` from `lib/events.ts` returns an `EventDetail` carrying `id`, `slug`, `title`, `excerpt`, `content`, `categoryLabel`, `place`, `startsAt`, `endsAt`, `allDay`.
- Produces:
  - `type RosterSession = { id: string; sessionDate: string; slot: Slot; target: number; note: string; memberIds: string[]; memberNames: string[] }`
  - `async function loadRoster(eventId: string): Promise<{ sessions: RosterSession[]; viewerId: string | null }>`
  - `function Permanences({ sessions, viewerId, eventSlug }: { sessions: RosterSession[]; viewerId: string | null; eventSlug: string })`
  - server actions `joinSession(formData: FormData)` and `leaveSession(formData: FormData)`

- [ ] **Step 1: Write the failing component test**

Create `tests/unit/permanences.test.tsx`:

```tsx
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Permanences } from '@/components/agenda/Permanences'
import type { RosterSession } from '@/lib/rosters'

const VIEWER = '11111111-1111-1111-1111-111111111111'
const OTHER = '22222222-2222-2222-2222-222222222222'

function session(overrides: Partial<RosterSession> = {}): RosterSession {
  return {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    sessionDate: '2026-05-16',
    slot: 'matin',
    target: 2,
    note: '',
    memberIds: [],
    memberNames: [],
    ...overrides,
  }
}

describe('Permanences', () => {
  it('renders nothing at all when the event has no session', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).toBe('')
  })

  it('renders nothing when the viewer is not signed in', () => {
    // loadRoster already returns an empty list for a caller RLS refuses, so
    // this is belt and braces — but a null viewer has no button to press and
    // a half-rendered block would only confuse.
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={null} eventSlug="prix-general" />,
    )
    expect(html).toBe('')
  })

  it('shows the date in French with the slot label', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).toContain('samedi 16 mai 2026')
    expect(html).toContain('Matin')
  })

  it('counts the signed-up members against the target', () => {
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[session({ memberIds: [OTHER], memberNames: ['Jeanne Dupont'] })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).toContain('1/2')
    expect(html).toContain('Jeanne Dupont')
  })

  it('marks an understaffed session in words, not by colour alone', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).toContain('Il manque du monde')
  })

  it('does not mark a session that has reached its target', () => {
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[
          session({ memberIds: [VIEWER, OTHER], memberNames: ['Archer A', 'Archer B'] }),
        ]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).not.toContain('Il manque du monde')
  })

  it('offers to sign the viewer up when they are not on the session', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).toContain('Je m’inscris')
    expect(html).not.toContain('Me désinscrire')
  })

  it('offers to remove the viewer when they are already on it', () => {
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[session({ memberIds: [VIEWER], memberNames: ['Moi'] })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).toContain('Me désinscrire')
    expect(html).not.toContain('Je m’inscris')
  })

  it('never puts the member id in the form — identity comes from the session', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    // A field naming the profile would be a parameter the caller controls,
    // and the policy would then be enforcing a value the attacker supplied.
    expect(html).not.toContain(VIEWER)
  })

  it('shows the note when the club has filled one in', () => {
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[session({ note: 'accueil à partir de 9h' })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).toContain('accueil à partir de 9h')
  })

  it('uses no brass label on the parchment-2 surface', () => {
    // --laiton on --parchemin-2 is 2.95:1, below the 3:1 floor and well
    // below the 4.5:1 small text needs. --sauge on --parchemin-2 is 4.99:1.
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).not.toContain('text-laiton')
    expect(html).not.toContain('hover:text-laiton')
  })
})
```

**Verified before this plan was written, so you need not doubt it:** no existing unit test renders a component whose `<form>` carries a function action, so this was probed with a throwaway test. `renderToStaticMarkup` handles it — it emits `<form action="javascript:throw new Error('React form unexpectedly submitted.')">`, renders the hidden inputs normally, and appends a small replay `<script>`. Two consequences: the hidden-input assertions above are non-vacuous, and the rendered HTML contains the word `Error`, so never assert on that string in this file.

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- tests/unit/permanences.test.tsx`
Expected: FAIL — `Failed to resolve import "@/components/agenda/Permanences"`.

- [ ] **Step 3: Write the data layer**

Create `lib/rosters.ts`:

```ts
import { createServerClient } from '@/lib/supabase/server'
import type { Slot } from '@/lib/sessions'

export type RosterSession = {
  id: string
  /** 'YYYY-MM-DD' */
  sessionDate: string
  slot: Slot
  target: number
  note: string
  memberIds: string[]
  memberNames: string[]
}

/**
 * The roster for one event, as the caller is allowed to see it.
 *
 * There is no membership check here and there must not be one:
 * list_event_sessions() carries is_approved_member() in its own WHERE, so a
 * visitor, a pending member and a suspended member all receive an empty
 * list rather than an error. A check in this file would be a second
 * definition of the rule, free to drift from the first.
 *
 * viewerId comes back alongside because the block needs it to decide which
 * button to show — never to decide what the caller may see.
 */
export async function loadRoster(
  eventId: string,
): Promise<{ sessions: RosterSession[]; viewerId: string | null }> {
  const supabase = await createServerClient()

  const [{ data: userData }, { data, error }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc('list_event_sessions', { p_event_id: eventId }),
  ])

  if (error) {
    // An outage must not read as "this event has no permanences".
    console.error(`loadRoster failed for event "${eventId}":`, error)
    return { sessions: [], viewerId: userData?.user?.id ?? null }
  }

  const sessions = (data ?? []).map((row) => ({
    id: row.id,
    sessionDate: row.session_date,
    slot: row.slot as Slot,
    target: row.target,
    note: row.note,
    memberIds: row.member_ids ?? [],
    memberNames: row.member_names ?? [],
  }))

  return { sessions, viewerId: userData?.user?.id ?? null }
}
```

- [ ] **Step 4: Write the server actions**

Create `app/(public)/(vie-de-la-compagnie)/agenda/roster-actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'

/**
 * No is_approved_member() check in either action, deliberately. The insert
 * policy on session_signups carries `profile_id = auth.uid() and
 * is_approved_member()`, and the delete policy carries
 * `profile_id = auth.uid()`. Re-checking here would create a second
 * definition of the rule that can drift from the policy — the same reasoning
 * as app/admin/agenda/actions.ts.
 *
 * The member's identity comes from the session, never from the form. A
 * hidden profile field would be a value the caller controls, and the policy
 * would then be enforcing the attacker's own claim.
 */
export async function joinSession(formData: FormData) {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée. Reconnectez-vous.' }

  const sessionId = String(formData.get('sessionId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  if (!sessionId) return { error: 'Permanence inconnue.' }

  const { error } = await supabase
    .from('session_signups')
    .insert({ session_id: sessionId, profile_id: user.id })

  // 23505 is the composite primary key refusing a second signup. Someone
  // double-clicking is not an error worth showing them; they are on the
  // list, which is what they asked for.
  if (error && error.code !== '23505') {
    console.error('joinSession failed:', error)
    return { error: 'Inscription impossible.' }
  }

  if (slug) revalidatePath(`/agenda/${slug}`)
  return { error: null }
}

export async function leaveSession(formData: FormData) {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée. Reconnectez-vous.' }

  const sessionId = String(formData.get('sessionId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  if (!sessionId) return { error: 'Permanence inconnue.' }

  // The profile_id filter is not the security boundary — the delete policy
  // is. It is here so the statement expresses what it means to do.
  const { error } = await supabase
    .from('session_signups')
    .delete()
    .eq('session_id', sessionId)
    .eq('profile_id', user.id)

  if (error) {
    console.error('leaveSession failed:', error)
    return { error: 'Désinscription impossible.' }
  }

  if (slug) revalidatePath(`/agenda/${slug}`)
  return { error: null }
}
```

- [ ] **Step 5: Write the block**

Create `components/agenda/Permanences.tsx`:

```tsx
import { formatSessionDate, SLOT_LABELS } from '@/lib/sessions'
import type { RosterSession } from '@/lib/rosters'
import { joinSession, leaveSession } from '@/app/(public)/(vie-de-la-compagnie)/agenda/roster-actions'

/**
 * The members-only roster beneath an event.
 *
 * Renders nothing when there is nothing to render — an event with no
 * sessions, or a caller who received an empty list because RLS refused
 * them. A visitor is not told a roster exists.
 */
export function Permanences({
  sessions,
  viewerId,
  eventSlug,
}: {
  sessions: RosterSession[]
  viewerId: string | null
  eventSlug: string
}) {
  if (sessions.length === 0 || !viewerId) return null

  return (
    <section className="mt-10" aria-labelledby="permanences">
      <h2 id="permanences" className="mb-2 text-2xl">
        Permanences
      </h2>
      <p className="mb-6 text-secondaire">
        Inscrivez-vous sur les demi-journées où vous pouvez être présent.
      </p>

      <ul className="not-prose space-y-2">
        {sessions.map((session) => {
          const signedUp = session.memberIds.includes(viewerId)
          const short = session.memberIds.length < session.target

          return (
            <li
              key={session.id}
              className="rounded-sm bg-parchemin-2 p-4 sm:flex sm:items-start sm:justify-between sm:gap-4"
            >
              <div>
                <p className="font-semibold text-foret">
                  {formatSessionDate(session.sessionDate)} — {SLOT_LABELS[session.slot]}
                </p>

                {session.note && <p className="mt-1 text-secondaire">{session.note}</p>}

                <p className="mt-1 text-secondaire">
                  {session.memberIds.length}/{session.target}
                  {session.memberNames.length > 0 && ` — ${session.memberNames.join(', ')}`}
                </p>

                {/* In words, not by colour: a state communicated only by
                    colour is communicated to some readers and not others. */}
                {short && (
                  <p className="label-caps mt-1 text-sauge">Il manque du monde</p>
                )}
              </div>

              <form action={signedUp ? leaveSession : joinSession} className="mt-3 sm:mt-0">
                <input type="hidden" name="sessionId" value={session.id} />
                <input type="hidden" name="slug" value={eventSlug} />
                <button
                  type="submit"
                  className="label-caps inline-block rounded-sm border border-foret px-4 py-2 font-semibold text-foret transition-colors hover:bg-foret hover:text-parchemin"
                >
                  {signedUp ? 'Me désinscrire' : 'Je m’inscris'}
                </button>
              </form>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
```

- [ ] **Step 6: Run the component test to verify it passes**

Run: `npm test -- tests/unit/permanences.test.tsx`
Expected: PASS.

The apostrophe in `Je m’inscris` is U+2019, and both the component and the test must use the same character. If an assertion fails on it, make them match — do not switch one to `'`.

- [ ] **Step 7: Wire it into the event page**

Modify `app/(public)/(vie-de-la-compagnie)/agenda/[slug]/page.tsx` — add the imports and render the block after `renderTipTap(event.content)`:

```tsx
import { notFound } from 'next/navigation'
import { getEvent } from '@/lib/events'
import { loadRoster } from '@/lib/rosters'
import { formatParisWhen } from '@/lib/paris-time'
import { renderTipTap } from '@/lib/tiptap/render'
import { Permanences } from '@/components/agenda/Permanences'
```

and inside the component, after the `if (!event) notFound()` line:

```tsx
  // Runs after the 404 check, so an event the caller may not see costs no
  // second query. loadRoster returns an empty list for anyone RLS refuses,
  // and Permanences renders nothing for an empty list — there is no
  // visibility check on this path and there must not be one.
  const { sessions, viewerId } = await loadRoster(event.id)
```

and in the returned JSX, after `{renderTipTap(event.content)}`:

```tsx
      <Permanences sessions={sessions} viewerId={viewerId} eventSlug={event.slug} />
```

- [ ] **Step 8: Verify the whole suite, types and build**

Run: `npm test && npm run typecheck && npm run lint && npm run build`
Expected: all pass. The build's route table must still show `/agenda/[slug]` and no new segment.

- [ ] **Step 9: Commit**

```bash
git add lib/rosters.ts components/agenda/Permanences.tsx tests/unit/permanences.test.tsx "app/(public)/(vie-de-la-compagnie)/agenda/roster-actions.ts" "app/(public)/(vie-de-la-compagnie)/agenda/[slug]/page.tsx"
git commit -m "feat: show the permanences roster to signed-in members"
```

---

## Task 4: The admin roster screen

**Files:**
- Create: `app/admin/agenda/[id]/permanences/page.tsx`
- Create: `app/admin/agenda/permanences-actions.ts`
- Create: `components/admin/RosterEditor.tsx`
- Modify: `app/admin/agenda/[id]/page.tsx` (add the link)

**Interfaces:**
- Consumes: `generateSessions`, `parseSlots`, `parseWeekdays`, `SLOT_LABELS`, `formatSessionDate`, `type Slot` from `lib/sessions.ts` (Task 2). `type RosterSession` from `lib/rosters.ts` (Task 3). `list_directory()` RPC from migration 0008, returning rows with `id` and `display_name`.
- Produces: nothing later tasks consume.

- [ ] **Step 1: Write the admin actions**

Create `app/admin/agenda/permanences-actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { generateSessions, parseSlots, parseWeekdays } from '@/lib/sessions'

/**
 * No is_publisher() check anywhere in this file. The write policies on
 * event_sessions and session_signups are the gate; re-checking here would
 * create a second definition free to drift from the first. A non-publisher's
 * write simply affects no rows. Same reasoning as app/admin/agenda/actions.ts.
 */
function revalidateRoster(eventId: string, slug: string) {
  revalidatePath(`/admin/agenda/${eventId}/permanences`)
  if (slug) revalidatePath(`/agenda/${slug}`)
}

export async function generateRoster(formData: FormData) {
  const supabase = await createServerClient()

  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  const from = String(formData.get('from') ?? '')
  const to = String(formData.get('to') ?? '')
  const target = Number(formData.get('target') ?? 1)
  const weekdays = parseWeekdays(formData.getAll('weekdays'))
  const slots = parseSlots(formData.getAll('slots'))

  if (!eventId) return { error: 'Événement inconnu.' }
  if (!from || !to) return { error: 'Les deux dates sont obligatoires.' }
  if (!Number.isInteger(target) || target < 0) {
    return { error: 'Le nombre de personnes doit être un entier positif.' }
  }
  if (weekdays.length === 0) return { error: 'Choisissez au moins un jour de la semaine.' }
  if (slots.length === 0) return { error: 'Choisissez au moins une demi-journée.' }

  const generated = generateSessions(from, to, weekdays, slots)
  if (generated.length === 0) {
    return { error: 'Aucune demi-journée dans cette période. Vérifiez les dates.' }
  }

  // on conflict do nothing, never read-then-write: re-running the generator
  // after the club adds a week must add what is missing and leave the rest —
  // including its signups — untouched. The unique constraint does that work.
  const { error } = await supabase.from('event_sessions').upsert(
    generated.map((session) => ({
      event_id: eventId,
      session_date: session.sessionDate,
      slot: session.slot,
      target,
    })),
    { onConflict: 'event_id,session_date,slot', ignoreDuplicates: true },
  )

  if (error) {
    console.error('generateRoster failed:', error)
    return { error: 'Génération impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}

export async function updateSession(formData: FormData) {
  const supabase = await createServerClient()

  const sessionId = String(formData.get('sessionId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  const target = Number(formData.get('target') ?? 1)
  const note = String(formData.get('note') ?? '').trim()

  if (!sessionId) return { error: 'Permanence inconnue.' }
  if (!Number.isInteger(target) || target < 0) {
    return { error: 'Le nombre de personnes doit être un entier positif.' }
  }

  const { error } = await supabase
    .from('event_sessions')
    .update({ target, note })
    .eq('id', sessionId)

  if (error) {
    console.error('updateSession failed:', error)
    return { error: 'Modification impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}

export async function deleteSession(formData: FormData) {
  const supabase = await createServerClient()

  const sessionId = String(formData.get('sessionId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  if (!sessionId) return { error: 'Permanence inconnue.' }

  // Signups go with it, via the FK's on delete cascade. The button says so.
  const { error } = await supabase.from('event_sessions').delete().eq('id', sessionId)

  if (error) {
    console.error('deleteSession failed:', error)
    return { error: 'Suppression impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}

/** The board adding someone who phoned the president instead of using the site. */
export async function addMemberToSession(formData: FormData) {
  const supabase = await createServerClient()

  const sessionId = String(formData.get('sessionId') ?? '')
  const profileId = String(formData.get('profileId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')

  if (!sessionId) return { error: 'Permanence inconnue.' }
  if (!profileId) return { error: 'Choisissez un membre.' }

  const { error } = await supabase
    .from('session_signups')
    .insert({ session_id: sessionId, profile_id: profileId })

  if (error && error.code !== '23505') {
    console.error('addMemberToSession failed:', error)
    return { error: 'Inscription impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}

export async function removeMemberFromSession(formData: FormData) {
  const supabase = await createServerClient()

  const sessionId = String(formData.get('sessionId') ?? '')
  const profileId = String(formData.get('profileId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')

  if (!sessionId || !profileId) return { error: 'Permanence inconnue.' }

  const { error } = await supabase
    .from('session_signups')
    .delete()
    .eq('session_id', sessionId)
    .eq('profile_id', profileId)

  if (error) {
    console.error('removeMemberFromSession failed:', error)
    return { error: 'Retrait impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}
```

- [ ] **Step 2: Write the screen's markup**

Create `components/admin/RosterEditor.tsx`:

```tsx
import { formatSessionDate, SLOT_LABELS } from '@/lib/sessions'
import type { RosterSession } from '@/lib/rosters'
import {
  addMemberToSession,
  deleteSession,
  generateRoster,
  removeMemberFromSession,
  updateSession,
} from '@/app/admin/agenda/permanences-actions'

const WEEKDAYS = [
  { value: 1, label: 'Lundi' },
  { value: 2, label: 'Mardi' },
  { value: 3, label: 'Mercredi' },
  { value: 4, label: 'Jeudi' },
  { value: 5, label: 'Vendredi' },
  { value: 6, label: 'Samedi' },
  { value: 0, label: 'Dimanche' },
]

export function RosterEditor({
  eventId,
  eventSlug,
  eventTitle,
  sessions,
  members,
}: {
  eventId: string
  eventSlug: string
  eventTitle: string
  sessions: RosterSession[]
  members: { id: string; displayName: string }[]
}) {
  return (
    <>
      <h1 className="mb-2 text-3xl">Permanences</h1>
      <p className="mb-8 text-secondaire">{eventTitle}</p>

      <section className="mb-10 rounded-sm bg-parchemin-2 p-6">
        <h2 className="mb-4 text-xl">Générer des demi-journées</h2>
        <form action={generateRoster} className="space-y-4">
          <input type="hidden" name="eventId" value={eventId} />
          <input type="hidden" name="slug" value={eventSlug} />

          <div className="flex flex-wrap gap-4">
            <label className="block">
              <span className="label-caps block text-foret">Du</span>
              <input type="date" name="from" required className="mt-1 rounded-sm border p-2" />
            </label>
            <label className="block">
              <span className="label-caps block text-foret">Au</span>
              <input type="date" name="to" required className="mt-1 rounded-sm border p-2" />
            </label>
            <label className="block">
              <span className="label-caps block text-foret">Personnes par demi-journée</span>
              <input
                type="number"
                name="target"
                min={0}
                defaultValue={1}
                className="mt-1 w-24 rounded-sm border p-2"
              />
              {/* The club has not confirmed this number. Saying so on the
                  screen is what keeps a placeholder from becoming a fact. */}
              <span className="mt-1 block text-secondaire">
                À confirmer avec le bureau.
              </span>
            </label>
          </div>

          <fieldset>
            <legend className="label-caps text-foret">Jours</legend>
            <div className="mt-1 flex flex-wrap gap-4">
              {WEEKDAYS.map((day) => (
                <label key={day.value} className="flex items-center gap-2">
                  <input type="checkbox" name="weekdays" value={day.value} />
                  {day.label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="label-caps text-foret">Demi-journées</legend>
            <div className="mt-1 flex flex-wrap gap-4">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="slots" value="matin" defaultChecked />
                {SLOT_LABELS.matin}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="slots" value="apres_midi" defaultChecked />
                {SLOT_LABELS.apres_midi}
              </label>
            </div>
          </fieldset>

          <button
            type="submit"
            className="label-caps inline-block rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin"
          >
            Générer
          </button>
          <p className="text-secondaire">
            Relancer la génération ajoute les demi-journées manquantes sans toucher aux
            inscriptions existantes.
          </p>
        </form>
      </section>

      <h2 className="mb-4 text-xl">
        {sessions.length} demi-journée{sessions.length > 1 ? 's' : ''}
      </h2>

      {sessions.length === 0 && (
        <p className="text-secondaire">Aucune demi-journée pour le moment.</p>
      )}

      <ul className="space-y-4">
        {sessions.map((session) => (
          <li key={session.id} className="rounded-sm bg-parchemin-2 p-4">
            <p className="font-semibold text-foret">
              {formatSessionDate(session.sessionDate)} — {SLOT_LABELS[session.slot]}
            </p>

            <form action={updateSession} className="mt-3 flex flex-wrap items-end gap-3">
              <input type="hidden" name="sessionId" value={session.id} />
              <input type="hidden" name="eventId" value={eventId} />
              <input type="hidden" name="slug" value={eventSlug} />
              <label className="block">
                <span className="label-caps block text-foret">Personnes</span>
                <input
                  type="number"
                  name="target"
                  min={0}
                  defaultValue={session.target}
                  className="mt-1 w-20 rounded-sm border p-2"
                />
              </label>
              <label className="block flex-1">
                <span className="label-caps block text-foret">Note</span>
                <input
                  type="text"
                  name="note"
                  defaultValue={session.note}
                  className="mt-1 w-full rounded-sm border p-2"
                />
              </label>
              <button type="submit" className="label-caps rounded-sm border border-foret px-4 py-2 text-foret">
                Enregistrer
              </button>
            </form>

            <p className="mt-3 label-caps text-foret">
              Inscrits — {session.memberIds.length}/{session.target}
            </p>
            <ul className="mt-1 flex flex-wrap gap-2">
              {session.memberIds.map((memberId, index) => (
                <li key={memberId} className="flex items-center gap-1">
                  <span>{session.memberNames[index]}</span>
                  <form action={removeMemberFromSession}>
                    <input type="hidden" name="sessionId" value={session.id} />
                    <input type="hidden" name="profileId" value={memberId} />
                    <input type="hidden" name="eventId" value={eventId} />
                    <input type="hidden" name="slug" value={eventSlug} />
                    <button
                      type="submit"
                      aria-label={`Retirer ${session.memberNames[index]}`}
                      className="text-sauge"
                    >
                      ×
                    </button>
                  </form>
                </li>
              ))}
            </ul>

            <form action={addMemberToSession} className="mt-3 flex flex-wrap items-end gap-3">
              <input type="hidden" name="sessionId" value={session.id} />
              <input type="hidden" name="eventId" value={eventId} />
              <input type="hidden" name="slug" value={eventSlug} />
              <label className="block">
                <span className="label-caps block text-foret">Ajouter un membre</span>
                <select name="profileId" className="mt-1 rounded-sm border p-2" defaultValue="">
                  <option value="" disabled>
                    Choisir…
                  </option>
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.displayName}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="label-caps rounded-sm border border-foret px-4 py-2 text-foret">
                Ajouter
              </button>
            </form>

            <form action={deleteSession} className="mt-3">
              <input type="hidden" name="sessionId" value={session.id} />
              <input type="hidden" name="eventId" value={eventId} />
              <input type="hidden" name="slug" value={eventSlug} />
              <button type="submit" className="label-caps text-sauge underline">
                Supprimer cette demi-journée et ses inscriptions
              </button>
            </form>
          </li>
        ))}
      </ul>
    </>
  )
}
```

- [ ] **Step 3: Write the screen**

Create `app/admin/agenda/[id]/permanences/page.tsx`:

```tsx
import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { loadRoster } from '@/lib/rosters'
import { RosterEditor } from '@/components/admin/RosterEditor'

export const metadata = { title: 'Permanences' }

export default async function RosterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createServerClient()

  const { data: event, error } = await supabase
    .from('events')
    .select('id, slug, title')
    .eq('id', id)
    .maybeSingle()

  // Same rule as the event edit page: a query failure must not read as
  // "this event does not exist".
  if (error) {
    console.error(`admin/agenda/[id]/permanences: query failed for id "${id}"`, error)
    throw new Error('Impossible de charger cet événement.')
  }
  if (!event) notFound()

  const [{ sessions }, { data: directory }] = await Promise.all([
    loadRoster(event.id),
    supabase.rpc('list_directory'),
  ])

  return (
    <RosterEditor
      eventId={event.id}
      eventSlug={event.slug}
      eventTitle={event.title}
      sessions={sessions}
      members={(directory ?? []).map((row) => ({
        id: row.id,
        displayName: row.display_name,
      }))}
    />
  )
}
```

- [ ] **Step 4: Link it from the event editor**

Modify `app/admin/agenda/[id]/page.tsx`. Read the file first, then add a link to the roster screen next to the page's heading, matching whatever markup that file already uses for its own headings:

```tsx
      <a href={`/admin/agenda/${id}/permanences`} className="label-caps text-foret underline">
        Gérer les permanences
      </a>
```

- [ ] **Step 5: Verify types, lint and build**

Run: `npm run typecheck && npm run lint && npm run build`
Expected: all pass, and the build's route table gains `/admin/agenda/[id]/permanences`.

- [ ] **Step 6: Check the screen by hand**

Start the dev server and, signed in as a publisher, visit an event's `/admin/agenda/<id>/permanences`. Generate a two-day range with both slots, confirm four sessions appear, then **run the same generation again** and confirm the count stays at four. That is the `on conflict do nothing` path, and it is the one that would silently double the roster if it were wrong.

Report what you observed. If you cannot reach a signed-in publisher session, say so rather than reporting the step as done.

- [ ] **Step 7: Run the full unit suite**

Run: `npm test`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add "app/admin/agenda/[id]/permanences" app/admin/agenda/permanences-actions.ts components/admin/RosterEditor.tsx "app/admin/agenda/[id]/page.tsx"
git commit -m "feat: add the admin permanences screen and its generator"
```

---

## Task 5: End-to-end, including the leak test

**Files:**
- Create: `tests/e2e/permanences.spec.ts`

**Interfaces:**
- Consumes: everything from Tasks 1–4. `tests/e2e/fixtures.ts` exports `assertLocalSupabase`, `createPublisher(email, password)`, `createSuspendedAuthor(…)`, `createApprovedMember(…)`, `createPendingMember(email, password)`, `deletePublisher(id)`. **Read `tests/e2e/fixtures.ts` and `tests/e2e/agenda.spec.ts` before writing this file** — take the sign-in helper's real name and arity from the file, not from this plan.
- Produces: nothing.

- [ ] **Step 1: Read the two files this spec is modelled on**

Read `tests/e2e/fixtures.ts` in full, and read `tests/e2e/agenda.spec.ts` for its `beforeAll` seeding, its sign-in helper, and its `afterAll` teardown. Cycle 4's three plan defects were all test code written from memory of a file instead of from the file — this step exists to break that pattern.

- [ ] **Step 2: Write the spec**

Create `tests/e2e/permanences.spec.ts`. Use the seeding, sign-in and teardown helpers exactly as the files in Step 1 expose them. The spec must cover:

1. **A member signs up.** Signed in as an approved member, open the seeded event's page, press `Je m’inscris` on the first session, and assert the member's display name appears and the button now reads `Me désinscrire`.
2. **A member unsubscribes.** Press `Me désinscrire` and assert the name is gone and the button reads `Je m’inscris` again.
3. **A member cannot remove another.** With a second member already signed up (seeded via the service role), assert the page shows that member's name and that the only submit control in the roster belongs to the viewer — the second member's row carries no remove button on the public block.
4. **The leak test.** Fetch the same event page **signed out** and assert that neither seeded member's display name appears, and that the string `Permanences` does not appear. Assert against the seeded names as constants, exactly as `agenda.spec.ts` does with its own secrets — do not assert against a shared `FORBIDDEN` list that other specs depend on.
5. **A pending member sees nothing.** Signed in as a pending member, the event page renders without the `Permanences` heading.

Seed the parent event with `visibility: 'public'` — a members-only parent would hide the roster for the wrong reason and the leak test would pass without proving anything.

Every seeded string must carry a unique stamp, as `agenda.spec.ts` does, so a re-run does not collide with a leftover row.

- [ ] **Step 3: Write the teardown**

Add an `afterAll` that deletes the event it created (its sessions and signups cascade) and every user it created.

`gallery.spec.ts` never deletes its album, which is why the local suite fails on its second run — HANDOFF §4. **This spec must not add a second instance of that debt.** Verify it by running the suite twice in Step 5.

- [ ] **Step 4: Reset the database and run the spec**

Run: `npx supabase db reset && npm run test:e2e -- permanences`
Expected: PASS.

- [ ] **Step 5: Prove the teardown works**

Run: `npm run test:e2e -- permanences` a second time, **without** resetting the database.
Expected: PASS again. A failure here means the teardown is incomplete — fix it rather than reporting the run as green after a reset.

- [ ] **Step 6: Mutation check — the leak assertion**

In `components/agenda/Permanences.tsx`, temporarily remove the `!viewerId` half of the early return:

```tsx
  if (sessions.length === 0) return null
```

This alone will not leak, because `loadRoster` returns no sessions for a caller RLS refuses. To make the leak real, also make `list_event_sessions` unconditional by dropping `and public.is_approved_member()` from its WHERE in `supabase/migrations/0010_session_rosters.sql`, then `npx supabase db reset`.

Run: `npm run test:e2e -- permanences`
Expected: the leak test FAILS.

**Record which assertion actually went red.** If the leak test still passes, the test is not testing what it claims — say so rather than restoring and moving on.

Restore both files, run `npx supabase db reset`, and confirm green.

- [ ] **Step 7: Verify the tree is clean of the mutation**

Run: `git status --short && git diff`
Expected: only `tests/e2e/permanences.spec.ts` is untracked; no modification remains in the migration or the component.

- [ ] **Step 8: Full suite**

Run: `npx supabase db reset && npm test && npm run test:e2e && npm run lint && npm run typecheck && npm run build`
Expected: all pass. Report the unit/RLS and e2e counts.

- [ ] **Step 9: Commit**

```bash
git add tests/e2e/permanences.spec.ts
git commit -m "test: cover the permanences roster end to end"
```

---

## After the plan

Once every task's review is clean, update the documentation in one commit before finishing the branch:

- `docs/HANDOFF.md` — add migration `0010` to the deployment steps as an **outstanding `npx supabase db push`**; add the four club questions from spec §9 to the verification list; add any new silent-breakage trap this cycle discovered to §3.
- `.superpowers/PROJECT-CONTEXT.md` — a §12 for cycle 5, following §11's shape: what the cycle taught, coupling to preserve, carried forward.

**Migration `0010` will not be on production until someone runs `npx supabase db push`.** A git push and a schema push are separate actions and neither implies the other — and unlike cycle 4, this cycle *has* a migration.
