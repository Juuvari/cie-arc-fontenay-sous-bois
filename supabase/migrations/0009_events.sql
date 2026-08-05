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

-- School holidays and ad-hoc closures. `reason` is restricted to publishers:
-- the table grant below excludes it for anon/authenticated, and
-- list_series_exceptions() is the only path that returns it, gated by
-- is_publisher(). Column grants are per-role and `authenticated` covers
-- every member, so no column grant alone could express "publishers only" —
-- hence the security-definer function rather than a wider column grant.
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
--
-- Currently redundant: "publishers write events" below is FOR ALL, and a
-- FOR ALL policy's USING also gates SELECT, so this policy is unreachable
-- SQL today — no test can distinguish its presence from its absence. Kept
-- anyway as a guard: if that write policy is ever narrowed to `for insert,
-- update, delete`, this one becomes load-bearing again, and its absence
-- would silently remove publishers' access to drafts.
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

-- Currently redundant with "publishers write series" below, for the same
-- reason as "publishers read every event" above (FOR ALL's USING also
-- gates SELECT). Kept as the same guard against a future narrowing of that
-- write policy.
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

-- `reason` is narrowed below the table-level grant already issued above.
-- anon/authenticated keep only the columns the public agenda needs
-- (cancelled_on, via series_id for the join); service_role's full SELECT
-- from the grant above is untouched. `reason` reaches a caller only through
-- list_series_exceptions(), which checks is_publisher() itself.
--
-- Table-level SELECT is revoked outright for anon/authenticated, not merely
-- narrowed by RLS — every query against this table must project columns
-- explicitly from here on. A bare `select *` (including PostgREST's
-- `.select()` with no argument, and the embed form
-- `event_series?select=id,event_series_exceptions(*)`) now fails with
-- 42501 for both roles. `.select('*', { count: 'exact', head: true })`
-- fails too, but silently: a HEAD response carries no body, so
-- supabase-js surfaces only an empty `{ message: '' }` error object.
-- Explicit projections work as expected — `.select('series_id,
-- cancelled_on')`, `event_series_exceptions(cancelled_on)`,
-- `.select('cancelled_on', { count: 'exact', head: true })` — and are what
-- every caller of this table, including later tasks, must use.
revoke select on public.event_series_exceptions from anon, authenticated;
grant select (series_id, cancelled_on) on public.event_series_exceptions
  to anon, authenticated;

-- Same shape as 0008's list_directory(): is_publisher() in the WHERE, not a
-- raise, so a non-publisher gets zero rows rather than an error — the
-- absence of a reason is not itself information worth protecting.
--
-- This function is the *only* path to a reason, for publishers too: the
-- column grant above never included `reason`, so a publisher's own
-- `.select('reason')` — or a bare `.select()` / `.select('*')` — against
-- the table fails with 42501 exactly like anon's does. `authenticated`
-- does retain table-level INSERT and UPDATE including `reason` (RLS-gated
-- to publishers by "publishers write exceptions"), so a publisher can set
-- a reason but must come back through this RPC to read it — an insert or
-- update against this table must not project `reason`, or use a bare
-- `.select()`, in its own response.
create or replace function public.list_series_exceptions(target uuid)
returns table (cancelled_on date, reason text) as $$
  select e.cancelled_on, e.reason
  from public.event_series_exceptions e
  where e.series_id = target
    and public.is_publisher()
  order by e.cancelled_on;
$$ language sql stable security definer set search_path = public, pg_catalog;

-- Functions are executable by PUBLIC by default. Leaving that in place is
-- the same class of default that produced cycle 1's open-signup privilege
-- escalation.
revoke execute on function public.list_series_exceptions(uuid) from public, anon;
grant execute on function public.list_series_exceptions(uuid) to authenticated;
