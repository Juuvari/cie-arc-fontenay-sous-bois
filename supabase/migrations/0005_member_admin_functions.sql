-- Administrative writes live in security definer functions rather than in
-- grants: column grants are per-role, and `authenticated` covers members
-- and admins alike, so a grant would let any member promote themselves.

create or replace function public.assert_admin() returns void as $$
begin
  if not public.is_admin() then
    raise exception 'Action réservée aux administrateurs.'
      using errcode = 'insufficient_privilege';
  end if;
end;
$$ language plpgsql stable security definer set search_path = public, pg_catalog;

-- Without this, a null or unknown target silently matches zero rows in the
-- final UPDATE (a no-op success), or — worse, for suspend_member — makes
-- assert_not_last_admin count every approved admin as "other than target"
-- and misreport "this would leave the Compagnie without an administrator"
-- for a target that was never a real row to begin with.
create or replace function public.assert_member_exists(target uuid) returns void as $$
begin
  if target is null or not exists (select 1 from public.profiles where id = target) then
    raise exception 'Membre introuvable.'
      using errcode = 'no_data_found';
  end if;
end;
$$ language plpgsql stable security definer set search_path = public, pg_catalog;

-- Refuses any action that would leave zero approved admins. Without this an
-- admin can demote or suspend themselves and lock everyone out, recoverable
-- only by writing SQL in the Supabase dashboard.
create or replace function public.assert_not_last_admin(target uuid) returns void as $$
declare
  remaining integer;
begin
  -- Lock the approved-admin set before counting: without this, two admins
  -- acting on each other concurrently (A demotes B, B demotes A) can each
  -- see the other still approved, both pass the check, and both commit —
  -- leaving zero admins. The lock serializes the second caller behind the
  -- first's commit, so it recounts against the post-update state.
  perform 1 from public.profiles
  where role = 'admin' and status = 'approved'
  for update;

  select count(*) into remaining
  from public.profiles
  where role = 'admin' and status = 'approved' and id is distinct from target;

  if remaining = 0 then
    raise exception 'Impossible : cette action laisserait la Compagnie sans administrateur.'
      using errcode = 'check_violation';
  end if;
end;
$$ language plpgsql volatile security definer set search_path = public, pg_catalog;

create or replace function public.approve_member(target uuid) returns void as $$
begin
  perform public.assert_admin();
  perform public.assert_member_exists(target);

  -- Excludes already-approved targets: without this, calling approve_member
  -- on someone already approved overwrites approved_at/approved_by (destroying
  -- the original approval provenance) and nulls signup_message again, acting
  -- as an undocumented reinstate. reinstate_member is the function for that.
  update public.profiles
  set status = 'approved',
      approved_at = now(),
      approved_by = auth.uid(),
      signup_message = null
  where id = target
    and status <> 'approved';
end;
$$ language plpgsql security definer set search_path = public, pg_catalog;

create or replace function public.suspend_member(target uuid) returns void as $$
begin
  perform public.assert_admin();
  perform public.assert_member_exists(target);
  perform public.assert_not_last_admin(target);

  update public.profiles set status = 'suspended' where id = target;
end;
$$ language plpgsql security definer set search_path = public, pg_catalog;

create or replace function public.reinstate_member(target uuid) returns void as $$
begin
  perform public.assert_admin();
  perform public.assert_member_exists(target);

  update public.profiles set status = 'approved' where id = target;
end;
$$ language plpgsql security definer set search_path = public, pg_catalog;

create or replace function public.set_member_role(target uuid, new_role text) returns void as $$
begin
  perform public.assert_admin();
  perform public.assert_member_exists(target);

  -- `new_role not in (...)` evaluates to NULL (not true) when new_role is
  -- NULL, so the whitelist check silently passes a NULL through — and
  -- `new_role <> 'admin'` is likewise NULL, so the last-admin guard below
  -- would never run either. Both branches must treat NULL as "not admin,
  -- and not a valid role" explicitly rather than relying on to a NULL
  -- comparison falling out of the `if`.
  if new_role is null or new_role not in ('member', 'author', 'admin') then
    raise exception 'Rôle inconnu : %', coalesce(new_role, 'NULL')
      using errcode = 'check_violation';
  end if;

  if new_role is distinct from 'admin' then
    perform public.assert_not_last_admin(target);
  end if;

  update public.profiles set role = new_role where id = target;
end;
$$ language plpgsql security definer set search_path = public, pg_catalog;

grant execute on function public.approve_member(uuid) to authenticated;
grant execute on function public.suspend_member(uuid) to authenticated;
grant execute on function public.reinstate_member(uuid) to authenticated;
grant execute on function public.set_member_role(uuid, text) to authenticated;

-- assert_admin, assert_member_exists and assert_not_last_admin are internal:
-- only the four functions above should reach them, invoked as their
-- definer. A bare CREATE FUNCTION leaves proacl NULL, which PostgreSQL
-- treats as "EXECUTE granted to PUBLIC" by default — so without this
-- explicit revoke, any authenticated or even anonymous caller could invoke
-- these directly. There is no write path through them (they only raise or
-- return void), but assert_not_last_admin still doubles as a read oracle
-- for "does at least one other approved admin exist" — worth closing.
revoke execute on function public.assert_admin() from public;
revoke execute on function public.assert_member_exists(uuid) from public;
revoke execute on function public.assert_not_last_admin(uuid) from public;
