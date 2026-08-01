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

-- RLS alone is not enough: PostgREST also requires the classic table-level
-- privilege before it will even attempt a query (see the same note in
-- 0002_rls_policies.sql). Without this grant, every request from the
-- service-role client fails with 42501 "permission denied" — which the
-- rate limiter's deliberate fail-open then silently absorbs, so the check
-- looks like it works while actually never running. Granted to
-- service_role only: anon and authenticated have no business here.
grant select, insert on public.contact_rate_limit to service_role;
