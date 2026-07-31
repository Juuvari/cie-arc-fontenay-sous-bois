create extension if not exists "uuid-ossp";

-- Publisher accounts. Extends auth.users with a display name and a role.
-- 'member' is not a publisher (see is_publisher() in 0002) — it is the safe
-- default for any account that isn't explicitly promoted by an admin, and is
-- also the role planned for the future carpooling feature.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null,
  role text not null default 'member' check (role in ('member', 'author', 'admin')),
  created_at timestamptz not null default now()
);

create table public.posts (
  id uuid primary key default uuid_generate_v4(),
  slug text not null unique,
  title text not null,
  excerpt text not null default '',
  content jsonb not null default '{"type":"doc","content":[]}'::jsonb,
  cover_image_path text,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  author_id uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The public list query filters on these two columns together.
create index posts_published_idx
  on public.posts (status, published_at desc);

create table public.gallery_albums (
  id uuid primary key default uuid_generate_v4(),
  slug text not null unique,
  title text not null,
  description text not null default '',
  event_date date,
  cover_image_id uuid,
  created_at timestamptz not null default now()
);

create table public.gallery_images (
  id uuid primary key default uuid_generate_v4(),
  album_id uuid not null references public.gallery_albums on delete cascade,
  storage_path text not null,
  alt_text text not null default '',
  width integer not null,
  height integer not null,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create index gallery_images_album_idx
  on public.gallery_images (album_id, position);

-- Deferred so an album and its cover image can be inserted in one transaction.
alter table public.gallery_albums
  add constraint gallery_albums_cover_fk
  foreign key (cover_image_id) references public.gallery_images on delete set null
  deferrable initially deferred;

-- Keep updated_at honest without trusting the client to send it.
create function public.touch_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger posts_touch_updated_at
  before update on public.posts
  for each row execute function public.touch_updated_at();

-- Create a profile automatically whenever an auth user is created — whether
-- by an admin via the service role, or (should signup ever be re-enabled)
-- by a stranger via the public API. Always lands as 'member': promotion to
-- 'author'/'admin' is a separate, deliberate admin action, never implicit.
create function public.handle_new_user() returns trigger as $$
begin
  insert into public.profiles (id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)), 'member');
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_catalog;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;
