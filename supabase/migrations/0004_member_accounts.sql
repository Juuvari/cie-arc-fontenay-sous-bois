-- Account lifecycle. `status` is deliberately separate from `role`:
-- folding "pending" into role would break is_publisher() and make states
-- like "suspended admin" unrepresentable.
alter table public.profiles
  add column status text not null default 'pending'
    check (status in ('pending', 'approved', 'suspended')),
  add column signup_message text,
  add column approved_at timestamptz,
  add column approved_by uuid references public.profiles on delete set null;

-- BACKFILL, and it must run before is_publisher() is redefined below.
-- Every existing profile predates this column. Leaving them at the
-- 'pending' default would make the new is_publisher() return false for
-- every current author and admin — locking the club out of its own admin
-- with recovery only via dashboard SQL.
update public.profiles set status = 'approved', approved_at = now();

create index profiles_status_idx on public.profiles (status);

create or replace function public.is_approved_member() returns boolean as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'approved'
  );
$$ language sql stable security definer set search_path = public, pg_catalog;

create or replace function public.is_admin() returns boolean as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and status = 'approved'
  );
$$ language sql stable security definer set search_path = public, pg_catalog;

-- MODIFIED: suspension must beat role. Without the status clause a
-- suspended author keeps full write access to posts, gallery and storage.
create or replace function public.is_publisher() returns boolean as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('author', 'admin')
      and status = 'approved'
  );
$$ language sql stable security definer set search_path = public, pg_catalog;

grant execute on function public.is_approved_member() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- Reads. A table-level SELECT grant overrides column grants, so it must be
-- revoked before the column grants mean anything.
revoke select on public.profiles from anon, authenticated;

-- anon needs exactly enough for an article byline.
grant select (id, display_name) on public.profiles to anon;

grant select (id, display_name, role, status, created_at,
              signup_message, approved_at, approved_by)
  on public.profiles to authenticated;

drop policy if exists "profiles are publicly readable" on public.profiles;

create policy "display names are publicly readable"
  on public.profiles for select to anon using (true);

create policy "members read their own profile"
  on public.profiles for select to authenticated
  using (id = auth.uid());

create policy "admins read every profile"
  on public.profiles for select to authenticated
  using (public.is_admin());
