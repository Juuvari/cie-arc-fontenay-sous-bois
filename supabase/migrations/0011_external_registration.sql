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

-- Nobody but service_role gets a direct grant on this table — not anon,
-- not authenticated, not even publishers. A crafted PostgREST request
-- cannot reach it at all, from any role. The only writer is
-- register_for_session(), and the only reads/deletes are the two functions
-- below (list_session_registrations, cancel_registration), both scoped and
-- both gated on is_publisher() rather than a table-wide policy.
--
-- An earlier version of this migration granted authenticated SELECT and
-- DELETE with a `using (is_publisher())` DELETE policy and no SELECT
-- policy, on the theory that the SELECT grant alone was enough for a
-- DELETE's WHERE clause to evaluate. Verified directly against Postgres
-- (a raw session as `authenticated`, RLS on, no SELECT policy): the DELETE
-- ran without error but matched zero rows every time — the SELECT grant is
-- necessary for the WHERE clause to be parsed, but a SELECT *policy* is
-- separately necessary for the row to be visible to the scan the DELETE
-- performs, and neither the grant nor the DELETE policy substitutes for
-- it. Restoring a SELECT policy would have fixed the delete, but it would
-- also hand every publisher unfiltered PostgREST access to every
-- registrant's name, email and phone across every session — the table
-- holds the personal data of people with no relationship to the club, some
-- possibly minors, and least exposure wins. A SECURITY DEFINER function
-- avoids the conflict entirely: it runs with the function owner's
-- privileges, so no caller-side table grant is needed at all.
revoke all on public.session_registrations from anon, authenticated;
grant select, delete on public.session_registrations to service_role;
grant insert on public.session_registrations to service_role;

-- Cancellation, as a scoped function rather than a table-level DELETE
-- policy — see the comment above for why. `is_publisher()` in the body,
-- not a raising guard, so a non-publisher calling it directly gets `false`
-- rather than deleting anything; same shape as list_session_registrations.
create function public.cancel_registration(p_registration_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if not public.is_publisher() then
    return false;
  end if;

  delete from public.session_registrations where id = p_registration_id;
  return found;
end;
$$;

revoke execute on function public.cancel_registration(uuid) from public, anon;
grant execute on function public.cancel_registration(uuid) to authenticated;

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
--
-- Returns jsonb rather than bare text so the caller never has to trust its
-- own copy of the session's date, slot and event title — which may be stale
-- (a publisher can edit a session between page render and submit; with ISR
-- a page can be stale for hours). Those three fields are read under the
-- same row lock as the capacity check, so what this function hands back is
-- the truth the write itself used. 'ferme' returns them as null: a stranger
-- must not learn anything about a session id that doesn't exist or isn't
-- open, including its date.
create function public.register_for_session(
  p_session_id uuid,
  p_first_name text,
  p_last_name  text,
  p_email      text,
  p_phone      text,
  p_club       text
) returns jsonb
-- { "result": 'ok'|'complet'|'ferme'|'doublon',
--   "session_date": 'YYYY-MM-DD'|null, "slot": 'matin'|'apres_midi'|null,
--   "event_title": text|null }
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_open         boolean;
  v_capacity     smallint;
  v_taken        integer;
  v_session_date date;
  v_slot         text;
  v_event_title  text;
begin
  select s.public_registration, s.public_capacity, s.session_date, s.slot, e.title
    into v_open, v_capacity, v_session_date, v_slot, v_event_title
    from public.event_sessions s
    join public.events e on e.id = s.event_id
   where s.id = p_session_id
     for update of s;

  -- One answer for "no such session" and "not open to the public": a
  -- stranger must not be able to probe which session ids exist.
  if not found or not v_open then
    return jsonb_build_object(
      'result', 'ferme', 'session_date', null, 'slot', null, 'event_title', null
    );
  end if;

  select count(*) into v_taken
    from public.session_registrations
   where session_id = p_session_id;

  if v_taken >= v_capacity then
    return jsonb_build_object(
      'result', 'complet',
      'session_date', v_session_date, 'slot', v_slot, 'event_title', v_event_title
    );
  end if;

  insert into public.session_registrations
    (session_id, first_name, last_name, email, phone, club)
  values (p_session_id, p_first_name, p_last_name, p_email, p_phone, p_club);

  return jsonb_build_object(
    'result', 'ok',
    'session_date', v_session_date, 'slot', v_slot, 'event_title', v_event_title
  );
exception
  -- Turns the unique index into a message instead of a 500. Reached AFTER
  -- v_session_date/v_slot/v_event_title are populated, since the select
  -- above runs before the insert that can raise this.
  when unique_violation then
    return jsonb_build_object(
      'result', 'doublon',
      'session_date', v_session_date, 'slot', v_slot, 'event_title', v_event_title
    );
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
