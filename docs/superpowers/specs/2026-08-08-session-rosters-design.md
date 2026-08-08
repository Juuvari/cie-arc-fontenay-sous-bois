# Permanences — session rosters beneath an event

**Date:** 2026-08-08
**Cycle:** 5 (see §10 for what follows)
**Status:** approved, ready for a plan

---

## 1. What this is

The prix général runs over several weeks. Across it there are roughly 25–30
half-days, and each one needs members present to welcome the archers who come
to shoot. Today that roster lives on paper and in the president's memory.

This cycle gives it a home: sessions beneath a parent event, and a members-only
roster over them. A signed-in member sees which half-days are short of people
and puts their name down. The board sees the whole grid and can adjust it.

It is the first item in the order recorded at the end of the cycle-3 spec, and
it depends on cycle 3's `events` table, which is already on production.

**The club is real. Never invent a date, a time, a price, a person's name or a
number of people.** Everything in this spec that the club has not yet confirmed
is listed in §9 as a question, not baked in as a default.

---

## 2. Scope

**In:**

- `event_sessions` — a half-day beneath an event
- `session_signups` — a member's name against a half-day
- A `Permanences` block on the event's public page, rendered only for approved
  members
- An admin screen: generate a range of sessions, edit them, and adjust anyone's
  signup

**Out, deliberately:**

- **External registration.** Archers from other clubs entering their own
  details. That is anonymous writes to the database — a security posture this
  site has never had — and it remains its own cycle, its own spec, its own
  review pass. Nothing here anticipates it beyond not blocking it.
- **Notification when a hole appears.** Email is still on Resend's sandbox
  sender and delivers only to the account owner (HANDOFF §2). Building a
  notification against a mailer that silently drops its recipients would ship
  something untestable.
- **A "my permanences" digest** in the members' area, and any export. Both are
  real wants. Both are easier to design after the club has used the plain
  version for one season.
- **Any change to the agenda, the homepage or the month grid.** Sessions are
  internal structure. They are not events and they never appear in a calendar.

---

## 3. Schema

New migration, `0010_session_rosters.sql`.

```sql
create table public.event_sessions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  session_date date not null,
  slot text not null check (slot in ('matin', 'apres_midi')),
  target smallint not null default 1 check (target >= 0),
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (event_id, session_date, slot)
);

create index event_sessions_event_idx
  on public.event_sessions (event_id, session_date, slot);

create table public.session_signups (
  session_id uuid not null references public.event_sessions on delete cascade,
  profile_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, profile_id)
);
```

Four decisions worth their reasoning:

**`session_date` is a `date`, not a `timestamptz`.** A permanence is a half-day,
not an instant. Cycle 3 spent a whole task on Paris time because events happen
at a moment and a moment has a timezone; a date does not. This removes the DST
question rather than answering it, and no code in this cycle may call
`parisParts` on a session. Stated here so nobody rediscovers it.

**`slot` is a two-value enum, and there are no clock times.** The club has not
confirmed when a permanence starts or ends, and inventing `09:00` would be a
lie the schema caused. `note` is the escape hatch: free text the admin fills in
(`accueil à partir de 9h`) once the board says so. This follows cycle 3's
`all_day`, which exists for the same reason.

**The unique constraint is what makes the generator safe.** Generating a range
twice must add the missing half-days and skip the ones already there. Without
the constraint, an admin extending the prix général by a week would double the
first three weeks of the roster, and the duplicates would each carry their own
signups.

**The composite primary key is the "no double signup" rule.** Not an
application check, not a `select` before an `insert`, so no race can defeat it.

`target` is soft. Nothing in the schema or the policies refuses the third
volunteer on a session with a target of two. An over-staffed half-day is not a
problem worth an error message; an under-staffed one is what the screen marks.

---

## 4. Access control

Access control lives in Postgres and is never re-checked in application code.
This cycle changes nothing about that.

Both tables get `alter table … enable row level security`, and the helpers are
cycle 2's, unchanged: `is_approved_member()`, `is_publisher()`.

### `event_sessions`

| Operation | Policy |
|---|---|
| select | `is_approved_member()` |
| insert / update / delete | `is_publisher()` |

**There is no public read.** Unlike `events`, whose `public` visibility is the
whole point, a roster is internal club organisation. An anonymous visitor sees
the prix général's description and learns nothing about who staffs it — even
though the parent event is public. The parent's visibility must not leak into
the child's.

What is protected here is the **association**, not the names. Display names are
already readable by `anon` (migration 0004, `display names are publicly
readable`, with a column grant limiting it to `id` and `display_name`). The
secret is that *this person is at the club on that Saturday afternoon* —
a movement pattern, and a stronger claim about a real person than their name
alone.

### `session_signups`

| Operation | Policy |
|---|---|
| select | `is_approved_member()` |
| insert | `with check (profile_id = auth.uid() and is_approved_member())` |
| delete | `using (profile_id = auth.uid())` |
| insert / delete (publisher) | a second pair, `is_publisher()` |

The `profile_id = auth.uid()` check is the load-bearing line of this cycle. It
is what makes "you may only add yourself" true against a server action called
directly, with no page render and no button.

The board's adjust power is the second policy pair, not a code path. A member
who calls the same server action gets refused by Postgres.

**There is no update policy on `session_signups` at all.** The table is a pure
join; changing who a row belongs to is delete-then-insert, both already
governed. An update policy would be a third way to reach the same state and a
third thing to get wrong.

### Reading the roster

One `security definer` function, following `list_directory()`'s precedent
(migration 0008) exactly:

```sql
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
  select s.id, s.session_date, s.slot, s.target, s.note,
         coalesce(array_agg(p.id order by p.display_name)
                  filter (where p.id is not null), '{}'),
         coalesce(array_agg(p.display_name order by p.display_name)
                  filter (where p.id is not null), '{}')
  from public.event_sessions s
  left join public.session_signups g on g.session_id = s.id
  left join public.profiles p on p.id = g.profile_id
  where s.event_id = p_event_id
    and public.is_approved_member()
  group by s.id
  order by s.session_date, case s.slot when 'matin' then 0 else 1 end;
$$;

revoke execute on function public.list_event_sessions(uuid) from public;
grant execute on function public.list_event_sessions(uuid) to authenticated;
```

Three things this function settles:

- **Why it exists at all.** An authenticated member reads exactly one row of
  `profiles`: their own (`members read their own profile`, migration 0004;
  only `is_admin()` widens it). A member joining `session_signups` to
  `profiles` would therefore see their own name and `null` for everyone
  else. Loosening that policy to fix it would hand every member a read over
  the whole profile table — the opposite of what 0008 was careful to build.
  The projection belongs in a `security definer` function, as the directory's
  does.
- **`is_approved_member()` is in the `where`, not a guard clause**, so a
  pending or suspended caller gets an empty set rather than an error. Same
  shape as `list_directory()`.
- **The explicit `revoke`.** Cycle 1's functions carry Postgres's default
  `PUBLIC` execute grant — a known wart, listed in the cycle-3 spec's carried
  forward. This cycle does not add a sixth instance of it.

The slot ordering is an explicit `case`, not `order by slot`. `matin` sorting
before `apres_midi` is an accident of the alphabet that a future rename would
silently reverse.

---

## 5. The two screens

### 5.1 Member view — a block on `/agenda/<slug>`

Rendered when the event has sessions **and** the viewer is an approved member.
Otherwise the page is byte-for-byte what it is today. Visitors are not told a
roster exists.

Per session: the date in French, `Matin` or `Après-midi`, the note if any, the
names already down, and a count against the target (`1/2`). A session below its
target is marked — with a badge carrying text, not colour alone, because the
palette's contrast rules are enforced by `tests/unit/contrast.test.ts` and
colour alone communicates nothing to a reader who cannot see it.

Each row carries one `<form action={…}>` button: `Je m'inscris` or
`Me désinscrire`. Server actions on plain forms, as every other mutation in
this codebase does — no client component, works without JavaScript,
`revalidatePath` refreshes.

**The action takes the session id and nothing else.** Who is signing up comes
from `auth.uid()` inside the policy. A hidden form field naming the profile
would be a parameter the caller controls, and the policy would then be
enforcing a value the attacker supplied.

### 5.2 Admin view — `/admin/agenda/[id]/permanences`

Linked from the event's edit screen.

**The generator.** A start date, an end date, checkboxes for the weekdays,
checkboxes for `Matin` / `Après-midi`, and a default target. It writes the
cross-product. Re-running it after the club adds a week adds only what is
missing — that is the unique constraint's job, expressed as
`insert … on conflict do nothing`, never as a read-then-write.

**The list.** Every session, each with an editable target and note, a delete,
and the names — an `×` beside each to remove someone, and a member picker to
add someone who phoned the president instead of using the site.

Deleting a session cascades its signups. The button says so. That is a
destructive action, and a volunteer should not discover its consequences by
performing it.

---

## 6. The generator is a pure function

`lib/sessions.ts`:

```ts
export type Slot = 'matin' | 'apres_midi'
export type GeneratedSession = { sessionDate: string; slot: Slot }

/**
 * Every (date, slot) pair in the range, for the chosen weekdays.
 * Dates only — a session is a half-day, not an instant, so there is no
 * timezone here and no call to paris-time.
 */
export function generateSessions(
  from: string,          // 'YYYY-MM-DD'
  to: string,            // 'YYYY-MM-DD', inclusive
  weekdays: number[],    // 0 = Sunday … 6 = Saturday
  slots: Slot[],
): GeneratedSession[]
```

No database, no clock, no `Date.now()`. It is the one piece of logic in this
cycle with interesting edge cases, and keeping it pure is what makes those
cases testable without a fixture.

An empty `weekdays` or `slots` yields an empty array. A `to` before `from`
yields an empty array — not a throw: the admin form is where that is a
validation message, and a pure function returning nothing for an empty range is
the honest answer.

---

## 7. Testing

### RLS suite — `tests/rls/sessions.test.ts`

The persona matrix this project always fills in rather than samples:
anonymous, pending, suspended, approved member, publisher, against both tables.
The assertions that carry the design:

1. An approved member inserting a signup with **another member's**
   `profile_id` is refused. This is the proof that "who" comes from
   `auth.uid()`.
2. An approved member deleting **another member's** signup is refused.
3. A publisher can do both.
4. An anonymous reader gets **zero** rows from `event_sessions` even when the
   parent event's visibility is `public`.
5. Pending and suspended are tested explicitly against both tables, not assumed
   to behave like anonymous.
6. A non-approved caller of `list_event_sessions()` gets an empty set, not an
   error.

### Unit — `tests/unit/sessions.test.ts`

`generateSessions` over: a range crossing a month boundary; a range in which
the chosen weekday never occurs; a single-day range; empty `weekdays`; empty
`slots`; `to` before `from`. Exact expected arrays, not lengths.

### End-to-end — `tests/e2e/permanences.spec.ts`

- A member signs up and sees their name; unsubscribes and it is gone.
- A second member's row is visible but carries no remove control for the first.
- **The leak test**, run on every members-only surface in this project: fetch
  the parent event's page **signed out** and assert the seeded member names and
  the word `Permanences` are absent.
- `afterAll` deletes the event it created. `gallery.spec.ts` does not delete
  its album, which is why the local suite fails on its second run (HANDOFF §4).
  This cycle does not add a second instance of that debt.

### Mutation checks, named in the plan

Not left to the implementer's judgement:

- Remove `profile_id = auth.uid()` from the insert policy → assertion 1 must
  go red.
- Remove `is_approved_member()` from `event_sessions`' select policy →
  assertion 4 must go red.

**Record which test actually fails, not which one was predicted.** Cycle 4's
mutation went red on a different persona than expected; the check was sound and
the prediction was wrong.

---

## 8. Decisions

| Decision | Why |
|---|---|
| Two new tables, not child events | A session as an `event` would need `parent_id is null` added to every existing agenda query — a filter that must never be forgotten, in a codebase whose rule is not to filter in application code |
| Not JSONB on the event | RLS cannot express "add only yourself, remove only yourself" over a blob; the rule would become application-enforced, breaking the one architectural invariant |
| `date`, not `timestamptz` | A half-day is not an instant. Removes the DST question instead of answering it |
| No clock times | The club has not confirmed them. `note` carries the truth once it is known |
| Soft target | An over-staffed half-day is not an error. A hard cap would need enforcement in Postgres and buys nothing the club asked for |
| Sessions readable by members only | The parent event's public visibility must not leak into the roster |
| A `security definer` list function | Members have no blanket read over `profiles`; the projection belongs in Postgres, as in 0008 |
| Generator pure, in `lib/` | The only interesting logic in the cycle; purity makes its edge cases testable without a database |
| No notification | Resend is still on the sandbox sender and silently drops non-owner recipients |

---

## 9. Questions for the club

None of these block implementation — the schema holds whatever the answers
are — but the roster is not truthful until they are answered. They belong on the
HANDOFF verification list:

1. **How many people staff a half-day?** Until the board says, `target`
   defaults to `1` because a default must be something; that number is a
   placeholder and is marked as one on the admin screen.
2. **What hours does a permanence run?** If there are standard hours, they go
   into each session's `note`.
3. **The prix général's real dates** for the coming season, before any session
   is generated on production.
4. **Are both half-days staffed every day it runs, or only some?** This only
   affects which boxes the admin ticks in the generator, not the design.

---

## 10. Later cycles

Unchanged from the order recorded in the cycle-3 spec, minus this one:

1. **Prix général — external registration.** Anonymous writes: rate limiting,
   spam resistance, and the data-protection questions that come with holding
   the details of people who are not members.
2. **Carpooling** — rides against an event.
3. **Members-only posts** — a visibility column on `posts` plus a policy,
   reusing the existing editor. Independent of the others.
4. **Self-service email change** — once the club's domain is verified.
5. **iCal export** — needs a revocable-token design first.
6. **`cacheComponents` migration.**

---

## 11. Carried forward

Not introduced by this cycle, still open, and listed so it is not mistaken for
this cycle's debt:

- The only launch blocker remains **email**: Resend's sandbox sender delivers
  only to the account owner. Real members cannot be onboarded until the club's
  domain is verified in Resend DNS, Supabase custom SMTP, and `CONTACT_SENDER`
  in Vercel.
- `tests/e2e/gallery.spec.ts`, `publishing.spec.ts` and `tests/rls/events.test.ts`
  never delete what they create.
- Cycle 1's functions carry the default `PUBLIC` execute grant.
- `PostEditor.tsx` still carries the dead `state.saved` branch.
