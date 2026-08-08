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
grant select, insert, update, delete on public.event_sessions to authenticated, service_role;
grant select, insert, delete on public.session_signups to authenticated, service_role;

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
    )
  from public.event_sessions s
  left join public.session_signups g on g.session_id = s.id
  -- The approved-only filter belongs in this join's ON, not in the WHERE
  -- below. A WHERE would run after the left join and reject any row whose
  -- p.status came back null — which is every session with zero signups, or
  -- one where every signee is now suspended — deleting whole sessions from
  -- the roster instead of just the suspended member's name. In the ON, a
  -- suspended signee's profile row simply fails to match, exactly as if
  -- g.profile_id were null, and the session survives with one fewer name.
  -- Mirrors list_directory()'s `where p.status = 'approved'` (0008), applied
  -- at the join instead of the query's WHERE because this join is optional.
  left join public.profiles p
    on p.id = g.profile_id and p.status = 'approved'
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
revoke execute on function public.list_event_sessions(uuid) from public, anon;
grant execute on function public.list_event_sessions(uuid) to authenticated;
