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

-- Refuses any action that would leave zero approved admins. Without this an
-- admin can demote or suspend themselves and lock everyone out, recoverable
-- only by writing SQL in the Supabase dashboard.
create or replace function public.assert_not_last_admin(target uuid) returns void as $$
declare
  remaining integer;
begin
  select count(*) into remaining
  from public.profiles
  where role = 'admin' and status = 'approved' and id <> target;

  if remaining = 0 then
    raise exception 'Impossible : cette action laisserait la Compagnie sans administrateur.'
      using errcode = 'check_violation';
  end if;
end;
$$ language plpgsql stable security definer set search_path = public, pg_catalog;

create or replace function public.approve_member(target uuid) returns void as $$
begin
  perform public.assert_admin();

  update public.profiles
  set status = 'approved',
      approved_at = now(),
      approved_by = auth.uid(),
      signup_message = null
  where id = target;
end;
$$ language plpgsql security definer set search_path = public, pg_catalog;

create or replace function public.suspend_member(target uuid) returns void as $$
begin
  perform public.assert_admin();
  perform public.assert_not_last_admin(target);

  update public.profiles set status = 'suspended' where id = target;
end;
$$ language plpgsql security definer set search_path = public, pg_catalog;

create or replace function public.reinstate_member(target uuid) returns void as $$
begin
  perform public.assert_admin();

  update public.profiles set status = 'approved' where id = target;
end;
$$ language plpgsql security definer set search_path = public, pg_catalog;

create or replace function public.set_member_role(target uuid, new_role text) returns void as $$
begin
  perform public.assert_admin();

  if new_role not in ('member', 'author', 'admin') then
    raise exception 'Rôle inconnu : %', new_role using errcode = 'check_violation';
  end if;

  if new_role <> 'admin' then
    perform public.assert_not_last_admin(target);
  end if;

  update public.profiles set role = new_role where id = target;
end;
$$ language plpgsql security definer set search_path = public, pg_catalog;

grant execute on function public.approve_member(uuid) to authenticated;
grant execute on function public.suspend_member(uuid) to authenticated;
grant execute on function public.reinstate_member(uuid) to authenticated;
grant execute on function public.set_member_role(uuid, text) to authenticated;
