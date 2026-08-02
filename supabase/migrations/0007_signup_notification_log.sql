-- One row per fifteen-minute bucket. The primary key is the rate limit:
-- a concurrent second caller in the same bucket loses the insert rather
-- than racing a count, so a flood of signups produces one email per
-- bucket no matter how many arrive at once.
--
-- RLS on with no policies: only the service role touches it, like
-- contact_rate_limit (0003_contact_rate_limit.sql).
create table public.signup_notification_log (
  bucket timestamptz primary key,
  sent_at timestamptz not null default now()
);

alter table public.signup_notification_log enable row level security;

-- RLS alone is not enough: PostgREST also requires the classic table-level
-- privilege before it will even attempt a query (see the same note in
-- 0002_rls_policies.sql and 0003_contact_rate_limit.sql). CLI 2.110+ does
-- not auto-expose new tables, and contact_rate_limit shipped without this
-- grant — the rate limiter silently 403'd on every request until someone
-- noticed. Granted to service_role only: anon and authenticated have no
-- business here.
grant select, insert on public.signup_notification_log to service_role;
