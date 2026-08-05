-- Cycle 2. Profile fields, their visibility, and the directory's gate.

alter table public.profiles
  add column phone text,
  -- Opt-in. Nobody's mobile number becomes visible because a migration ran.
  add column phone_public boolean not null default false,
  -- Opt-out. Email is how the club already contacts its members.
  add column email_public boolean not null default true,
  add column bureau_role text,
  add column titre text;

-- Written as `is null or ... in (...)` rather than a bare `in (...)`.
-- A bare `in` would also admit NULL — a CHECK passes when it evaluates to
-- NULL — so the two forms behave identically here. The explicit form is
-- kept because NULL is a *meaningful* value in these columns ("holds no
-- title"), and the next person to read this should not have to work out
-- whether that was intended.
alter table public.profiles
  add constraint profiles_bureau_role_check
    check (bureau_role is null or bureau_role in (
      'capitaine', 'lieutenant', 'secretaire_general', 'secretaire_adjoint',
      'tresorier_general', 'tresorier_adjoint', 'commission_travaux')),
  add constraint profiles_titre_check
    check (titre is null or titre in (
      'censeur', 'officier_de_tir', 'porte_drapeau', 'porte_drapeau_adjoint',
      'connetable', 'empereur', 'roy', 'roitelet'));

-- The member edits these three about themselves. Added to the existing
-- grant (0002, extended by 0006), not replacing it. bureau_role and titre
-- stay ungranted: column grants are per-role and `authenticated` covers
-- every member, so granting them would let anyone award themselves a title.
grant update (phone, phone_public, email_public) on public.profiles to authenticated;

-- The profile page reads these back for the signed-in member. The row
-- policy from 0004 still restricts which rows: your own, or all when
-- is_admin(). anon is deliberately not granted any of them.
grant select (phone, phone_public, email_public, bureau_role, titre)
  on public.profiles to authenticated;

-- Administrative write, same shape as 0005's functions.
create or replace function public.set_member_titles(
  target uuid,
  new_bureau_role text,
  new_titre text
) returns void as $$
begin
  perform public.assert_admin();
  perform public.assert_member_exists(target);

  -- NULL is valid here and means "clear the title", so the guard is
  -- `is not null and not in (...)`. This is the mirror image of the bug in
  -- 0005's first draft, where a bare `not in` never fired for NULL because
  -- `NULL not in (...)` evaluates to NULL, and execution fell through.
  -- Getting it backwards here would reject clearing a title; getting it
  -- backwards there let a NULL role through. Both directions are easy to
  -- write wrong, which is why both are tested.
  if new_bureau_role is not null and new_bureau_role not in (
    'capitaine', 'lieutenant', 'secretaire_general', 'secretaire_adjoint',
    'tresorier_general', 'tresorier_adjoint', 'commission_travaux'
  ) then
    raise exception 'Fonction inconnue : %', new_bureau_role
      using errcode = 'check_violation';
  end if;

  if new_titre is not null and new_titre not in (
    'censeur', 'officier_de_tir', 'porte_drapeau', 'porte_drapeau_adjoint',
    'connetable', 'empereur', 'roy', 'roitelet'
  ) then
    raise exception 'Titre inconnu : %', new_titre
      using errcode = 'check_violation';
  end if;

  update public.profiles
  set bureau_role = new_bureau_role,
      titre = new_titre
  where id = target;
end;
$$ language plpgsql security definer set search_path = public, pg_catalog;

-- The directory. Hidden fields are NULL in the projection — not filtered
-- in application code, never present in the payload. is_approved_member()
-- in the WHERE means a pending or suspended caller gets zero rows.
--
-- Email lives on auth.users. This function is owned by postgres, so it
-- reads that table directly and the directory never touches the
-- service-role key — one fewer place in the application holding a key that
-- bypasses every policy.
create or replace function public.list_directory()
returns table (
  id uuid,
  display_name text,
  bureau_role text,
  titre text,
  email text,
  phone text
) as $$
  select p.id,
         p.display_name,
         p.bureau_role,
         p.titre,
         case when p.email_public then u.email::text end,
         case when p.phone_public then p.phone end
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.status = 'approved'
    and public.is_approved_member()
  order by p.display_name;
$$ language sql stable security definer set search_path = public, pg_catalog;

-- Functions are executable by PUBLIC by default. Leaving that in place is
-- the same class of default that produced cycle 1's open-signup privilege
-- escalation.
revoke execute on function public.list_directory() from public, anon;
grant execute on function public.list_directory() to authenticated;

revoke execute on function public.set_member_titles(uuid, text, text) from public, anon;
grant execute on function public.set_member_titles(uuid, text, text) to authenticated;
