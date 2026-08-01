-- Serverless functions share no memory, so the rate-limit counter lives in
-- Postgres. Only a salted hash of the IP is stored, never the address.
create table public.contact_rate_limit (
  id uuid primary key default uuid_generate_v4(),
  hashed_ip text not null,
  created_at timestamptz not null default now()
);

create index contact_rate_limit_lookup_idx
  on public.contact_rate_limit (hashed_ip, created_at desc);

alter table public.contact_rate_limit enable row level security;
-- No policies: only the service role, used by the server action, may touch it.
