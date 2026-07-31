alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.gallery_albums enable row level security;
alter table public.gallery_images enable row level security;

-- Grants: RLS filters rows, but PostgREST also requires the classic table-level
-- privilege before it will even attempt a query. Newer Supabase CLI/platform
-- defaults stop auto-granting anon/authenticated/service_role on new public-schema
-- tables (the cloud default), so this project grants explicitly. Grants are kept
-- no wider than the policies below actually allow, for defense in depth.
grant usage on schema public to anon, authenticated, service_role;

-- Supabase's own bootstrap ships a schema-wide `alter default privileges` that
-- hands anon/authenticated TRUNCATE, REFERENCES, TRIGGER and MAINTAIN on every
-- current *and future* table in public — TRUNCATE is not filtered by RLS.
-- Not reachable through PostgREST today, but this architecture's whole premise
-- is that RLS is the only defence, so a privilege RLS cannot see does not get
-- to stay just because nothing currently reaches it. Revoke it, and revoke it
-- for future tables too so it doesn't silently reappear.
revoke truncate, references, trigger, maintain
  on public.profiles, public.posts, public.gallery_albums, public.gallery_images
  from anon, authenticated;
alter default privileges in schema public
  revoke truncate, references, trigger, maintain on tables from anon, authenticated;

grant select on public.profiles to anon, authenticated, service_role;
-- Column-scoped on purpose: table-level UPDATE plus the row policy below would
-- constrain *which row* a user can touch but not *which column* — letting any
-- authenticated user rewrite their own `role` to 'author' or 'admin'. Postgres
-- enforces column privileges independently of any policy.
grant update (display_name) on public.profiles to authenticated;
grant update on public.profiles to service_role;
grant insert, delete on public.profiles to service_role;

grant select on public.posts to anon, authenticated, service_role;
grant insert, update, delete on public.posts to authenticated, service_role;

grant select on public.gallery_albums to anon, authenticated, service_role;
grant insert, update, delete on public.gallery_albums to authenticated, service_role;

grant select on public.gallery_images to anon, authenticated, service_role;
grant insert, update, delete on public.gallery_images to authenticated, service_role;

-- Helper: is the caller a signed-in publisher?
-- search_path pinned: a SECURITY DEFINER function otherwise resolves unqualified
-- names via the caller's search_path, which is the classic privilege-escalation
-- vector for this function type. Every reference here is already schema-qualified,
-- so this is defence-in-depth rather than a fix for a live hole.
create function public.is_publisher() returns boolean as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('author', 'admin')
  );
$$ language sql stable security definer set search_path = public, pg_catalog;

grant execute on function public.is_publisher() to authenticated, service_role;

-- posts: anonymous readers see published posts only.
create policy "posts are publicly readable when published"
  on public.posts for select
  using (status = 'published' and published_at is not null and published_at <= now());

create policy "publishers read every post"
  on public.posts for select
  to authenticated
  using (public.is_publisher());

create policy "publishers write posts"
  on public.posts for all
  to authenticated
  using (public.is_publisher())
  with check (public.is_publisher());

-- gallery: readable by everyone, writable by publishers.
create policy "albums are publicly readable"
  on public.gallery_albums for select using (true);

create policy "publishers write albums"
  on public.gallery_albums for all
  to authenticated
  using (public.is_publisher())
  with check (public.is_publisher());

create policy "images are publicly readable"
  on public.gallery_images for select using (true);

create policy "publishers write images"
  on public.gallery_images for all
  to authenticated
  using (public.is_publisher())
  with check (public.is_publisher());

-- profiles: display names are public; a user updates only their own row.
create policy "profiles are publicly readable"
  on public.profiles for select using (true);

create policy "users update their own profile"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- storage: public read, publisher write.
create policy "media is publicly readable"
  on storage.objects for select
  using (bucket_id = 'media');

create policy "publishers upload media"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'media' and public.is_publisher());

create policy "publishers delete media"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'media' and public.is_publisher());

-- Without this, storage.objects has no UPDATE policy at all, so any later
-- upload with { upsert: true } (overwriting an existing object) fails closed.
create policy "publishers update media"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'media' and public.is_publisher())
  with check (bucket_id = 'media' and public.is_publisher());
