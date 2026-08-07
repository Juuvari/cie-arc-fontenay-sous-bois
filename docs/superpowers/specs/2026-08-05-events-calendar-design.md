# Events and Calendar

**Date:** 2026-08-05
**Status:** Approved, ready for implementation planning
**Cycle:** 3 (see §11 for what follows)

---

## 1. Context

Cycle 2 built the members' area and gave approved members somewhere to go: a
landing page, their own profile, and a directory of the other members. What it
did not build is anything that changes week to week. The members' area is worth
visiting once.

This cycle builds the club's year: the events that make up it, the calendar that
displays them, and the public agenda that lets an outsider find out when the
next concours is. It is also the substrate two later cycles need — a carpool is
"who drives to which event", a tournament inscription is "who competes at which
event". Neither can be built until an event is a thing the database knows about.

**Language:** French throughout. This document is in English; all user-facing
strings and route segments are French.

**No invented content.** The club is real. The only rows any migration in this
cycle writes are the four category labels in §3.1. Every event is the club's to
enter.

## 2. Scope

### In scope

- The event model: one-off events, and recurring series with cancelled dates
- An admin-editable category lookup
- `/agenda` on the public site: public events, list view and month grid
- `/agenda/<slug>`: one canonical detail page per event
- `/espace-membres/agenda`: the same calendar, including members-only events
- `/admin/agenda`: create, edit and delete events and series
- A new "Prochains événements" section on the homepage

### Out of scope — later cycles, each its own spec

The prix général's structure is deliberately **not** in this cycle. It is one
event spanning several weeks with roughly 25–30 half-day sessions; members sign
up to staff those sessions, and archers from other clubs register to shoot them.
That is two subsystems, not one feature:

- **Session rosters** — sessions under a parent event, and the members-only
  availability roster over them.
- **External registration** — people with no account writing to the database.

The second is the reason for the split. Everything this site does today is
written by an authenticated, approved person. External registration introduces
anonymous writes: spam, flooding, and the personal data of archers who have no
relationship with the club and never agreed to one. That is a new security
posture, and it deserves a spec and a review pass that is not simultaneously
inventing the event model.

The prix général is representable in this cycle as an ordinary event in the
`concours` category, with its dates and description. Cycle 4 adds structure
beneath it; nothing here needs to change for that to happen.

### Out of scope — deliberately not built

- **iCal export or a subscription feed.** Genuinely useful, and likely wanted.
  But a subscription URL is a bearer token: whoever holds it reads the club's
  calendar indefinitely, with no session to revoke and no record of who has it.
  That is an authentication design, not a feature flag.
- **RSVP or attendance on ordinary events.** Cycle 4's territory. A weaker
  second version built here would have to be reconciled later.
- **Reminders and notifications.**
- **Per-occurrence detail pages for a series.** A training occurrence is not a
  linkable thing. Occurrences render inline in the calendar with their title,
  time and place, and are not clickable.

## 3. Data model

Four tables, in migration `0009_events.sql`.

### 3.1 `event_categories`

The club's own vocabulary. Four rows seeded:

| slug | label | sort_order |
|---|---|---|
| `concours` | Concours | 1 |
| `entrainement` | Entraînement | 2 |
| `tradition` | Tradition | 3 |
| `vie_de_la_compagnie` | Vie de la compagnie | 4 |

```sql
create table public.event_categories (
  slug text primary key,
  label text not null,
  -- Not named `position`: that is a Postgres function name, and a column
  -- sharing it reads ambiguously in every query that touches this table.
  sort_order smallint not null default 0
);
```

**Why a table and not a CHECK constraint.** Cycle 2 put the club's titles in
code, behind a CHECK constraint, because they are a fixed tradition. Categories
are not: the club's assembly may revise them. A lookup table means adding or
renaming one is an `INSERT` or `UPDATE` in the Supabase dashboard — no
migration, no deploy, no developer. The inconsistency with `lib/club-titles.ts`
is deliberate and this paragraph is why.

Events reference categories by foreign key, so a category cannot be deleted
while events still use it, and every event always has a label to render. Cycle
2's rule that a slug must never reach the screen is satisfied structurally here
rather than by a lookup function returning `null`.

### 3.2 `events`

The one-off. Shaped after `posts` deliberately, so the TipTap editor, the
allowlist renderer and `lib/slug.ts` all transfer unchanged.

```sql
create table public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  excerpt text not null default '',
  content jsonb not null default '{"type":"doc","content":[]}'::jsonb,
  category_slug text not null
    references public.event_categories on update cascade,
  place text not null default '',
  visibility text not null default 'brouillon'
    check (visibility in ('brouillon', 'membres', 'public')),
  starts_at timestamptz not null,
  ends_at timestamptz,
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
```

`public.touch_updated_at()` already exists (`0001`) and keeps `updated_at`
honest without trusting the client to send it.

**Place is free text.** Away concours happen at other clubs' grounds, so a
venue lookup would be premature — the club would spend more time maintaining a
list of other people's addresses than it would save.

**`all_day` exists so an event need not invent a time it does not have.** "Saint
Sébastien, samedi" is a real way for the club to describe its year; forcing a
`starts_at` of 00:00 and rendering "00h00" would be a lie the schema caused.
When `all_day` is true, `starts_at`'s date is used and its time ignored.

### 3.3 The visibility ladder

One column, three values, monotonic: `brouillon` → `membres` → `public`.

Audience and draft state are folded into a single value rather than kept as two
columns. There is one thing to reason about, one thing for a policy to check,
and no way to construct the nonsensical combination of "published, but visible
to nobody".

**A new event defaults to `brouillon`.** The failure modes are not symmetric:
forgetting to publish a concours is loud — someone asks why it is not on the
site — while accidentally publishing an assemblée générale is silent, and is
noticed, if ever, by an outsider. One extra click per event buys the difference
between "unlikely" and "impossible".

### 3.4 `event_series` and `event_series_exceptions`

The recurring rule lives in **its own table**, not as nullable columns on
`events`.

```sql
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
  -- 0 = Sunday because expansion happens in TypeScript, and matching the
  -- convention the expansion code uses removes an off-by-one translation at
  -- the boundary — the kind that is invisible until a Sunday series renders
  -- on Saturday.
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

create table public.event_series_exceptions (
  series_id uuid not null
    references public.event_series on delete cascade,
  cancelled_on date not null,
  reason text,
  primary key (series_id, cancelled_on)
);

create trigger event_series_touch_updated_at
  before update on public.event_series
  for each row execute function public.touch_updated_at();
```

**Why a separate table.** Folding the rule into `events` would mean five columns
that are NULL on almost every row, and — worse — a `starts_at` that means "when
this happens" on one row and "when the season begins" on another. That ambiguity
is how a query ends up correct for one kind of row and quietly wrong for the
other.

**Why a rule and not generated rows.** Weekly training for a season is roughly
40 dates per slot and 200+ across the slots. Materialised, they would bury every
concours and gathering under the thing everyone already knows, and changing a
time would mean rewriting every row. One rule row plus a handful of cancelled
dates says the same thing and stays editable.

The exceptions table is the school holidays and the ad-hoc closures. `reason` is
optional and shown to admins only.

**A series has no slug and no detail page.** Nothing links to one training
session.

### 3.5 Expansion

`lib/recurrence.ts` exports one pure function:

```ts
export type Occurrence = {
  seriesId: string
  title: string
  categorySlug: string
  place: string
  startsAt: Date
  endsAt: Date | null
  allDay: false
}

export function expandSeries(
  series: EventSeries,
  cancelledOn: readonly string[],   // ISO dates, 'YYYY-MM-DD'
  from: Date,
  to: Date,
): Occurrence[]
```

The calendar merges its output with the one-off events from the same window and
sorts by start time.

**This is not a violation of the project's rule that filtering lives in
Postgres.** RLS decides *which series rows the caller receives*. Expansion
decides only *how a row the caller is already permitted to see is drawn on a
grid*. `expandSeries` never receives a visibility value — that is the property
that makes it safe, and it is enforced by the `EventSeries` type it accepts.
Being pure is what makes it properly testable.

**Two failure modes, both silent, both spec'd here on purpose:**

**Daylight saving.** Training at 18h00 every Tuesday, expanded by adding seven
days to a `timestamptz` forty times, drifts by an hour the moment France changes
its clocks — and it drifts in the direction where the calendar still looks
plausible and the time is wrong. Expansion must step through **civil dates in
`Europe/Paris`** and attach the wall-clock time to each date, not add fixed
intervals. Tests cross the March and October boundaries in both directions.

**Rendering timezone.** Every date and time on every surface renders in
`Europe/Paris`, fixed, never the viewer's locale. A member checking the agenda
from holiday abroad must see the club's time, not their own.

Season boundaries are **inclusive** at both ends: an occurrence falling exactly
on `season_start` or `season_end` is produced.

## 4. Access control

RLS on all four tables. Grants are kept no wider than the policies allow, as in
`0002`.

```sql
grant select on public.event_categories, public.events,
                public.event_series, public.event_series_exceptions
  to anon, authenticated, service_role;

grant insert, update, delete on public.events, public.event_series,
                                public.event_series_exceptions
  to authenticated, service_role;

revoke truncate, references, trigger, maintain
  on public.event_categories, public.events,
     public.event_series, public.event_series_exceptions
  from anon, authenticated;
```

The `revoke` is belt-and-braces: `0002`'s `alter default privileges` already
covers tables created later in this schema. It is repeated explicitly because
that default applies only to tables created by the role that set it, and a
silent mismatch there would restore a privilege RLS cannot see.

`event_categories` gets **no write grant at all**. Revising the list is a
deliberate dashboard action, which is what the club asked for, and no API path
can reach it.

### 4.1 Policies on `events` and `event_series`

The same four on each:

```sql
create policy "public events are readable by anyone"
  on public.events for select
  using (visibility = 'public');

create policy "approved members read members' events"
  on public.events for select to authenticated
  using (visibility = 'membres' and public.is_approved_member());

create policy "publishers read every event"
  on public.events for select to authenticated
  using (public.is_publisher());

create policy "publishers write events"
  on public.events for all to authenticated
  using (public.is_publisher())
  with check (public.is_publisher());
```

Policies are OR'd, so the second only needs to name `membres` — `public` is
already covered by the first, for every role including `authenticated`. A
pending or suspended member therefore sees exactly what an anonymous visitor
sees, and nothing more, which is the intended behaviour.

`0004` modified `is_publisher()` to require `status = 'approved'`, so a
suspended admin loses event access without this cycle adding anything.

### 4.2 The exceptions policy

```sql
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

The read policy carries no visibility test of its own. A policy expression is
evaluated **as the caller**, so `event_series`' own RLS applies inside that
subquery and an invisible series yields no rows.

That is correct *because* of how Postgres evaluates policy subqueries, not
because the expression says so — which is exactly the kind of correctness that
stops being true if someone later wraps the lookup in a `security definer`
helper. It gets a dedicated negative-control test (§8).

`series_id` is written fully qualified. Unqualified, it resolves to the outer
table today only because `event_series` happens to have no column of that name;
adding one later would silently capture the reference and make every exception
row visible to everyone.

### 4.3 Categories

```sql
create policy "categories are publicly readable"
  on public.event_categories for select using (true);
```

No write policy exists, on top of no write grant.

## 5. Routes and surfaces

| Route | Audience | Rendering |
|---|---|---|
| `/agenda` | anyone | public events only; audience fixed by the route |
| `/agenda/<slug>` | anyone; RLS decides | per request |
| `/espace-membres/agenda` | approved members | public + members' events |
| `/admin/agenda` | publishers | everything, including `brouillon` |
| `/admin/agenda/nouveau`, `/admin/agenda/<id>` | publishers | event editor |
| `/admin/agenda/series/nouveau`, `/admin/agenda/series/<id>` | publishers | series editor |

**One detail URL per event.** `/agenda/<slug>` renders with the caller's
session: an anonymous visitor sees public events and gets a 404 for anything
else; an approved member additionally reaches members-only events. The
alternative — a second detail route under the members' area — would give the
same event two URLs depending on who is looking, and would mean deciding in
application code which one to link to.

The two list routes are separate for a different reason: each one's **audience
is fixed by its path**, so what it shows does not depend on who is asking, only
on which URL they asked for. The detail route is the single place where identity
changes the answer, which makes it the single place to test that hard.

To be exact about rendering: every public page in this project already goes
through `createServerClient()`, which awaits `cookies()`, so nothing here is
statically rendered today and `/agenda` is no exception. The deferred
`cacheComponents` migration (§11) is what would change that. "Cacheable" is not
a property this cycle can claim, and no task should try to make one of these
pages static.

**`/espace-membres/agenda` sits inside the existing gated layout**, and that
layout is *not* the data barrier — Next renders a page in parallel with its
layout, so an early return there hides pixels, not data. The gate is RLS, as
everywhere else in this project.

**`/espace-membres/agenda` must be covered by the middleware matcher.** It is
already, via the `/espace-membres/:path*` entry added at the end of cycle 2.

**The view toggle and month navigation are URL parameters**, not client state:
`?vue=grille` for the grid, `?vue=liste` or no parameter at all for the list;
`?mois=2026-09` for the month, the current month when absent. The pages stay
server components, a view is shareable, and both work with JavaScript disabled.

**Navigation.** `Agenda` is added to `lib/nav.ts`'s public items, to the
members' area navigation, and to `AdminNav`.

**The homepage** gains a new "Prochains événements" section — there is no
existing slot for it, despite what `docs/HANDOFF.md` §5 implies. It goes between
the Actualités section and `DisciplinesGrid`, and mirrors that section exactly:
`SectionHeading`, a three-column grid, an `unavailable` message, an empty
message, and a link on to `/agenda`.

It shows the next three **one-off** public events starting from now, ordered by
`starts_at`, and no series occurrences. Training would otherwise fill it every
week. The homepage announces what is different about this month, not the weekly
routine.

## 6. The calendar

One component family in `components/agenda/`, fed by one data function, rendered
two ways.

**List view is the default.** Chronological, grouped by month, with the category
as a coloured label. It reads well on a 375px phone, which is where most of the
club will open it.

**The month grid is the second view**, reached by `?vue=grille`. A plain HTML
`<table>` with a caption naming the month — accessible without a
keyboard-navigation layer to build, and degrading to something readable on a
phone rather than something unusable. Occurrences and events render as entries
within a day cell; events link to their detail page, series occurrences do not.

Both views receive the same already-merged, already-sorted array. Neither
performs filtering.

## 7. Admin

`/admin/agenda` lists events and series in two sections, events first, each
showing title, date or rule, category and visibility.

The **event editor** reuses `PostEditor`'s TipTap setup and toolbar. Its
distinct fields are date/time, `all_day`, place, category and visibility. The
slug is suggested from the title with the start year appended —
`concours-en-salle-2026` — so next year's edition does not collide with this
one; it stays editable, and the unique constraint is the real guarantee.

The **series editor** carries the rule — weekday, times, season range — and
edits cancelled dates inline as a list on the same form, because a cancelled
date means nothing away from the rule it cancels. Each cancelled date shows a
count of what it removes so an admin can see the effect before saving.

Deletion asks for confirmation and names what is being deleted. Cycle 1's member
screen shipped a one-click destructive `Refuser` and it was a review finding;
the same mistake is not repeated here.

## 8. Testing

### RLS suite (vitest, against the live local database)

The primary gate. Callers: anonymous, pending member, approved member,
suspended member, author, admin.

- Anonymous reads `public` events and series; `membres` and `brouillon` rows are
  absent.
- An approved member reads `public` and `membres`; `brouillon` is absent.
- A pending member and a suspended member see exactly what anonymous sees.
- A publisher reads all three, and writes.
- A plain member's `insert`, `update` and `delete` are refused on all three
  writable tables.
- Exceptions of a visible series are readable; exceptions of an invisible series
  return nothing — the dedicated negative control for §4.2.

**Every gate test seeds both a permitted row and a forbidden one.** This is
cycle 2's lesson written as a rule: two directory tests passed by asserting
"nothing exists to return" rather than "the gate refused me", and survived
having the security stripped out entirely. An empty result must be impossible
for the wrong reason.

Each gate is additionally verified by a negative control — remove the clause,
confirm the test fails, restore.

### Unit tests

`expandSeries` is tested where its failures are silent:

- across the March clock change (23h → 24h day) and the October one (25h day),
  in both directions, asserting the wall-clock hour is preserved
- cancelled dates removed, including one on `season_start` and one on
  `season_end`
- season boundaries inclusive at both ends
- a requested range clipping mid-season at each end
- a range containing no instance of the series' weekday → empty array
- a range entirely outside the season → empty array

`?mois=` parsing: a valid month, a malformed value, a missing value.

### End-to-end (Playwright)

- Anonymous `/agenda` shows a public event and not a members-only one.
- **A members-only event's title is absent from the raw response body** of an
  anonymous request to `/agenda` and to its detail URL, which returns 404.
  Asserted against the response text, not the DOM: cycle 1 proved data can sit
  in the flight payload while the screen shows nothing, and a `getByText`
  assertion cannot see that class of leak.
- A signed-in approved member sees the members-only event at
  `/espace-membres/agenda` and can open its detail page.
- A publisher creates an event, sets it to `public`, and it appears on
  `/agenda`.
- `?vue=grille` renders the month grid; `?mois=` moves between months.
- The homepage lists an upcoming public event and does not list a series
  occurrence.

Assertions target values that could not be true before the write — cycle 2
shipped a `toContainText('Roy')` that matched the row's own `<select>` options
and was true before the server action did anything.

## 9. Failure handling

**Reads fail closed.** `lib/events.ts` returns an empty list plus an
`unavailable` flag rather than throwing, following `lib/members.ts`. A database
blip shows "L'agenda est momentanément indisponible", not a 500 and not a
convincingly empty calendar.

**A malformed `?mois=` falls back to the current month.** A URL parameter is
user input; a calendar that 500s on a typo is worse than one that shows today.
Same for an unrecognised `?vue=`, which falls back to the list.

**A slug collision** surfaces as a French error on the editor, from the unique
constraint — not a silent overwrite.

**An event whose category was renamed** still renders: the foreign key
guarantees the row exists and the join always yields a label.

## 10. Decisions recorded

| Decision | Why |
|---|---|
| Categories in a table, not a CHECK constraint | The assembly may revise them; changing the list must not need a migration or a deploy |
| Recurrence as a rule plus exceptions | 200+ generated rows a season would bury real events, and a time change would rewrite all of them |
| Series in their own table | A `starts_at` meaning two different things is how queries go quietly wrong |
| Visibility as one ladder, not two columns | Removes the "published but invisible" state from existence |
| Default `brouillon` | Forgetting to publish is loud; accidentally publishing is silent |
| Authors and admins, via `is_publisher()` | The gate that already governs posts and the gallery; no new role concept |
| One dynamic detail route | One canonical URL per event beats two URLs for the same event |
| View and month in the URL | Server components, shareable, works without JavaScript |
| Expansion in TypeScript | It is presentation of authorised rows, not authorisation; purity makes it testable |
| Place as free text | Away events are at other clubs' grounds |
| Homepage excludes series | It announces what is different, not the weekly routine |

## 11. Later cycles

In dependency order:

1. **Prix général — session rosters.** Sessions beneath a parent event, and the
   members-only availability roster over them.
2. **Prix général — external registration.** Anonymous writes: rate limiting,
   spam resistance, and the data protection questions that come with holding
   the details of people who are not members.
3. **Carpooling** — rides against an event.
4. **Members-only posts** — likely a visibility column on `posts` plus a policy,
   reusing the existing editor. Independent of the others.
5. **Self-service email change** — once the club's domain is verified.
6. **iCal export** — needs a revocable-token design first.
7. **`cacheComponents` migration** — would let the header render server-side
   without making the public site dynamic.

## 12. Carried forward

Not introduced by this cycle, still open:

- Cycle 1's functions carry Postgres's default `PUBLIC` execute grant. Not
  exploitable — each checks `assert_admin()` or resolves on `auth.uid()` — but
  it is the same default that produced cycle 1's signup escalation, and cycle
  2's functions revoke it. Worth a cleanup migration.
- `gallery.spec.ts` and `publishing.spec.ts` leave fixed-slug fixtures behind,
  so a second e2e run without `npx supabase db reset` fails two tests. Any new
  e2e fixtures in this cycle must tear themselves down.
