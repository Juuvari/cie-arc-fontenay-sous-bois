# Member Accounts (Lifecycle) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let people register for a member account, hold them inert until an admin approves, and give admins a screen to manage members — with approval enforced in Postgres rather than in the UI.

**Architecture:** `profiles` gains a `status` column separate from `role`. Three `security definer` helpers (`is_approved_member`, `is_admin`, and a modified `is_publisher`) express access in SQL, and every members-only policy calls them. Administrative writes are `security definer` functions checking `is_admin()` internally, because column grants are per-role and would otherwise let any member promote themselves. Deleting an auth user needs the service role, so that one action is a server action rather than a database function.

**Tech Stack:** Next.js App Router, TypeScript, Tailwind v4, Supabase (Postgres + Auth + Storage), Resend, Vitest (unit + RLS), Playwright (e2e).

**Spec:** [`docs/superpowers/specs/2026-08-01-member-accounts-design.md`](../specs/2026-08-01-member-accounts-design.md)

## Global Constraints

- **Language:** every user-facing string and route segment is French. `<html lang="fr">`.
- **Colours are named tokens** in `@theme` (`app/globals.css`). No Tailwind arbitrary values, no defaults like `text-red-700` or `bg-white`. Use `--color-alerte` for errors.
- **Brass (`--laiton`, `#A97E44`) is not a small-text colour** — 3.23:1 on parchment. Small-caps labels on light grounds use `--foret`; link hovers use `--sauge`. Brass as a border is fine.
- **`Button` variants are ground-specific:** `outline` dark-ground only, `ghost` light-ground only, `solid` light.
- `contrastRatio` in `lib/contrast.ts` accepts **opaque hex only** — composite translucent colours over their background before measuring.
- **Accessibility:** WCAG AA — 4.5:1 body, 3:1 large text. Forms need real labels; helper text via `aria-describedby`, never folded into the accessible name. Errors use `role="alert"`, confirmations `role="status"`.
- **Access control lives in Postgres.** No re-filtering in application code; no UI-only gate.
- **The service-role key is server-only.** Never in a `NEXT_PUBLIC_*` variable, never imported by a client component.
- **TDD:** failing test first, watch it fail, then implement. Commit per task.
- Local Supabase must be running. Never run `supabase start`/`stop` from a task; `npx supabase db reset` is how migrations are applied locally.
- `gallery.spec.ts` and `publishing.spec.ts` are **not idempotent** — they create fixed-title fixtures with no teardown. Run `npx supabase db reset` before a full e2e run. If those two fail, check whether the suite has been run twice before assuming a regression.

---

## File Structure

**Database** — `supabase/migrations/0004_member_accounts.sql` (schema, helpers, grants, policies) and `0005_member_admin_functions.sql` (administrative functions).

**Routes**

| File | Responsibility |
|---|---|
| `app/(public)/connexion/page.tsx` | Login: email/password, Google, reset link |
| `app/(public)/inscription/page.tsx` | Signup: email/password, Google |
| `app/(public)/inscription/complement/page.tsx` | Name + introduction, post-authentication |
| `app/(public)/compte/en-attente/page.tsx` | Waiting page |
| `app/(public)/mot-de-passe/reinitialisation/page.tsx` | Request a reset |
| `app/(public)/mot-de-passe/nouveau/page.tsx` | Set a new password |
| `app/auth/callback/route.ts` | OAuth code exchange |
| `app/admin/membres/page.tsx` | Management screen |

**Server actions** — `app/(public)/connexion/actions.ts`, `app/(public)/inscription/actions.ts`, `app/(public)/mot-de-passe/actions.ts`, `app/admin/membres/actions.ts`.

**Library** — `lib/members.ts` (read queries), `lib/auth-status.ts` (the `MemberStatus` type and the "where should this user be sent" decision), `lib/notify-admins.ts` (rate-limited signup notification).

**Components** — `components/auth/GoogleButton.tsx`, `components/admin/MemberTable.tsx`, `components/admin/PendingRequestCard.tsx`.

**Tests** — `tests/rls/member-access.test.ts`, `tests/rls/admin-functions.test.ts`, `tests/unit/auth-status.test.ts`, `tests/e2e/signup.spec.ts`, `tests/e2e/member-admin.spec.ts`, `tests/e2e/password-reset.spec.ts`.

### Deviation from the spec

The spec (§10) calls for a unit test of the last-admin guard "as a pure function". The guard must run inside the `security definer` function, atomically with the update it protects — a TypeScript copy could be bypassed by calling the function directly, which is exactly the hole this design closes. It is therefore implemented in SQL and tested in the RLS suite. `lib/auth-status.ts` keeps the routing decision, which *is* pure and unit-tested.

---

## Task 1: Schema, helpers, grants, policies

**Files:**
- Create: `supabase/migrations/0004_member_accounts.sql`, `tests/rls/member-access.test.ts`
- Modify: `lib/supabase/types.ts` (regenerated)

**Interfaces:**
- Consumes: existing `profiles` (`id`, `display_name`, `role`, `created_at`) and `is_publisher()`.
- Produces: `profiles.status` / `signup_message` / `approved_at` / `approved_by`; SQL functions `is_approved_member()`, `is_admin()`, and a modified `is_publisher()`.

### The backfill is the dangerous part

Every existing profile predates `status`. A column defaulting to `'pending'` sets all of them to pending, and the modified `is_publisher()` then returns false for every current author and admin — **locking you out of the production admin the moment the migration runs**, with recovery only via SQL in the Supabase dashboard.

The migration must therefore backfill existing rows to `'approved'` in the same transaction that adds the column, before `is_publisher()` is redefined. Step 5 tests exactly this.

- [ ] **Step 1: Write the failing RLS tests**

Create `tests/rls/member-access.test.ts`:

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { anonClient, serviceClient } from './helpers'
import { createMemberClient, deleteUser } from './helpers'

let pendingId: string
let approvedId: string
let suspendedAuthorId: string

beforeAll(async () => {
  const admin = serviceClient()
  const mk = async (email: string, status: string, role: string) => {
    const { data, error } = await admin.auth.admin.createUser({
      email, password: 'motdepasse-de-test-42', email_confirm: true,
    })
    if (error) throw error
    await admin.from('profiles').update({ status, role }).eq('id', data.user.id)
    return data.user.id
  }
  pendingId = await mk('rls-pending@example.test', 'pending', 'member')
  approvedId = await mk('rls-approved@example.test', 'approved', 'member')
  suspendedAuthorId = await mk('rls-susp@example.test', 'suspended', 'author')
})

describe('anonymous column access to profiles', () => {
  it('can read display_name, so article bylines still work', async () => {
    const { data, error } = await anonClient().from('profiles').select('display_name')
    expect(error).toBeNull()
    expect(Array.isArray(data)).toBe(true)
  })

  it('cannot read role', async () => {
    const { error } = await anonClient().from('profiles').select('role')
    expect(error).not.toBeNull()
  })

  it('cannot read status', async () => {
    const { error } = await anonClient().from('profiles').select('status')
    expect(error).not.toBeNull()
  })

  it('cannot read signup_message', async () => {
    const { error } = await anonClient().from('profiles').select('signup_message')
    expect(error).not.toBeNull()
  })
})

describe('a suspended author', () => {
  it('cannot insert a post', async () => {
    const client = await createMemberClient('rls-susp@example.test')
    const { error } = await client.from('posts').insert({ slug: 'intrus', title: 'Intrus' })
    expect(error).not.toBeNull()
  })

  it('cannot insert a gallery album', async () => {
    const client = await createMemberClient('rls-susp@example.test')
    const { error } = await client.from('gallery_albums').insert({ slug: 'x', title: 'X' })
    expect(error).not.toBeNull()
  })
})

describe('a pending member', () => {
  it('cannot read another member row', async () => {
    const client = await createMemberClient('rls-pending@example.test')
    const { data } = await client.from('profiles').select('id').eq('id', approvedId)
    expect(data ?? []).toEqual([])
  })

  it('cannot approve itself', async () => {
    const client = await createMemberClient('rls-pending@example.test')
    await client.from('profiles').update({ status: 'approved' }).eq('id', pendingId)
    const admin = serviceClient()
    const { data } = await admin.from('profiles').select('status').eq('id', pendingId).single()
    expect(data?.status).toBe('pending')
  })

  it('cannot promote itself', async () => {
    const client = await createMemberClient('rls-pending@example.test')
    await client.from('profiles').update({ role: 'admin' }).eq('id', pendingId)
    const admin = serviceClient()
    const { data } = await admin.from('profiles').select('role').eq('id', pendingId).single()
    expect(data?.role).toBe('member')
  })
})

describe('an approved member', () => {
  it('can read its own row', async () => {
    const client = await createMemberClient('rls-approved@example.test')
    const { data } = await client.from('profiles').select('id, status').eq('id', approvedId)
    expect(data).toHaveLength(1)
  })
})
```

`createMemberClient(email)` already exists in `tests/rls/helpers.ts` from the original build — it signs in with the shared test password and returns an RLS-subject client. If its signature differs, adapt these calls rather than changing the helper, and say so in your report.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npm test -- tests/rls/member-access.test.ts`
Expected: FAIL — `column profiles.status does not exist`.

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/0004_member_accounts.sql`:

```sql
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
```

Note what is **not** here: no `UPDATE` grant on `status` or `role` for `authenticated`. Column grants are per-role, not per-row, so granting them would combine with the existing "update your own profile" policy to let any member approve and promote themselves. Administrative writes are functions, added in Task 2.

- [ ] **Step 4: Apply and regenerate types**

```bash
npx supabase db reset
npm run types:db
```

- [ ] **Step 5: Prove the backfill works**

This is the lockout guard. Run:

```bash
docker exec -i supabase_db_cie-arc-fontenay psql -U postgres -d postgres -At \
  -c "select count(*) from public.profiles where status <> 'approved';"
```

Expected: `0` — every pre-existing profile is approved.

A fresh local database has no pre-existing profiles, so this passes trivially. To test it meaningfully, seed a profile *before* the migration: check out the previous migration state, insert a row, then apply `0004` and re-run the count. Record the result in your report — a backfill nobody verified is the same as no backfill.

- [ ] **Step 6: Run the tests and confirm they pass**

Run: `npm test -- tests/rls/member-access.test.ts`
Expected: PASS — 10 tests.

- [ ] **Step 7: Negative control on `is_publisher()`**

Temporarily remove `and status = 'approved'` from `is_publisher()` in the migration, `npx supabase db reset`, and re-run.

Expected: the two "suspended author" tests FAIL. If they still pass, the tests are not exercising what they claim — **stop and report BLOCKED**.

Restore the clause, reset, confirm green, and capture both outputs in your report.

- [ ] **Step 8: Verify the full existing suite still passes**

The `profiles` grants changed, and the public site reads `display_name` for bylines.

Run: `npm test && npx supabase db reset && npm run test:e2e`
Expected: all green. A failure in `actualites` e2e means the byline read broke.

- [ ] **Step 9: Commit**

```bash
git add supabase/migrations/0004_member_accounts.sql tests/rls/member-access.test.ts lib/supabase/types.ts
git commit -m "feat: add member account status with approval-aware access control"
```

---

## Task 2: Administrative functions and the last-admin guard

**Files:**
- Create: `supabase/migrations/0005_member_admin_functions.sql`, `tests/rls/admin-functions.test.ts`

**Interfaces:**
- Consumes: `is_admin()`, `profiles.status` / `role` / `approved_at` / `approved_by` (Task 1).
- Produces: SQL functions `approve_member(uuid)`, `suspend_member(uuid)`, `reinstate_member(uuid)`, `set_member_role(uuid, text)`. Each returns `void` and raises an exception on refusal.

Deletion is **not** here — removing an auth user needs the service role, which a database function cannot use. It is a server action in Task 7.

### Why these are functions rather than grants

`authenticated` covers members and admins alike, and Postgres column grants are per-role. Granting `UPDATE(status, role)` would let any member set their own status to approved and role to admin. The privilege therefore lives inside `security definer` functions that check `is_admin()` themselves.

Each function must be tested **from a member session**, not only an admin one. A `security definer` function that forgets its internal check looks correct and is not.

- [ ] **Step 1: Write the failing tests**

Create `tests/rls/admin-functions.test.ts`:

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { serviceClient, createMemberClient } from './helpers'

let memberId: string
let adminId: string
let secondAdminId: string

async function mk(admin: ReturnType<typeof serviceClient>, email: string, status: string, role: string) {
  const { data, error } = await admin.auth.admin.createUser({
    email, password: 'motdepasse-de-test-42', email_confirm: true,
  })
  if (error) throw error
  await admin.from('profiles').update({ status, role }).eq('id', data.user.id)
  return data.user.id
}

beforeAll(async () => {
  const admin = serviceClient()
  memberId = await mk(admin, 'fn-member@example.test', 'pending', 'member')
  adminId = await mk(admin, 'fn-admin@example.test', 'approved', 'admin')
  secondAdminId = await mk(admin, 'fn-admin2@example.test', 'approved', 'admin')
})

describe('a non-admin calling administrative functions', () => {
  it('cannot approve anyone', async () => {
    const client = await createMemberClient('fn-member@example.test')
    const { error } = await client.rpc('approve_member', { target: memberId })
    expect(error).not.toBeNull()
  })

  it('cannot set a role', async () => {
    const client = await createMemberClient('fn-member@example.test')
    const { error } = await client.rpc('set_member_role', { target: memberId, new_role: 'admin' })
    expect(error).not.toBeNull()
  })

  it('leaves the target untouched after a refused call', async () => {
    const admin = serviceClient()
    const { data } = await admin.from('profiles').select('status, role').eq('id', memberId).single()
    expect(data?.status).toBe('pending')
    expect(data?.role).toBe('member')
  })
})

describe('an admin', () => {
  it('can approve a pending member and the approval is recorded', async () => {
    const client = await createMemberClient('fn-admin@example.test')
    const { error } = await client.rpc('approve_member', { target: memberId })
    expect(error).toBeNull()

    const admin = serviceClient()
    const { data } = await admin
      .from('profiles')
      .select('status, approved_at, approved_by, signup_message')
      .eq('id', memberId)
      .single()
    expect(data?.status).toBe('approved')
    expect(data?.approved_at).not.toBeNull()
    expect(data?.approved_by).toBe(adminId)
    expect(data?.signup_message).toBeNull()
  })

  it('rejects an unknown role', async () => {
    const client = await createMemberClient('fn-admin@example.test')
    const { error } = await client.rpc('set_member_role', { target: memberId, new_role: 'superuser' })
    expect(error).not.toBeNull()
  })
})

describe('the last-admin guard', () => {
  it('refuses to suspend the last remaining admin', async () => {
    const admin = serviceClient()
    await admin.from('profiles').update({ status: 'suspended' }).eq('id', secondAdminId)

    const client = await createMemberClient('fn-admin@example.test')
    const { error } = await client.rpc('suspend_member', { target: adminId })
    expect(error).not.toBeNull()

    const { data } = await admin.from('profiles').select('status').eq('id', adminId).single()
    expect(data?.status).toBe('approved')
  })

  it('refuses to demote the last remaining admin', async () => {
    const client = await createMemberClient('fn-admin@example.test')
    const { error } = await client.rpc('set_member_role', { target: adminId, new_role: 'member' })
    expect(error).not.toBeNull()
  })

  it('allows demoting an admin while another approved admin remains', async () => {
    const admin = serviceClient()
    await admin.from('profiles').update({ status: 'approved' }).eq('id', secondAdminId)

    const client = await createMemberClient('fn-admin@example.test')
    const { error } = await client.rpc('set_member_role', { target: secondAdminId, new_role: 'member' })
    expect(error).toBeNull()
  })
})
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npm test -- tests/rls/admin-functions.test.ts`
Expected: FAIL — `function public.approve_member(uuid) does not exist`.

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/0005_member_admin_functions.sql`:

```sql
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
  -- Lock the approved-admin set before counting. Without this the check is
  -- check-then-act: two admins concurrently demoting each other each see the
  -- other still approved, both guards pass, both updates touch different rows
  -- so neither blocks, and the club ends with zero admins.
  perform 1 from public.profiles
  where role = 'admin' and status = 'approved' for update;

  select count(*) into remaining
  from public.profiles
  where role = 'admin' and status = 'approved' and id is distinct from target;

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

  -- `is null or` is load-bearing: NULL not in (...) evaluates to NULL, so a
  -- bare `not in` check does not fire for NULL and execution falls through
  -- to the UPDATE with the guard never called.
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
```

`assert_admin` and `assert_not_last_admin` are deliberately **not** granted to `authenticated` — they are internal, and the callable functions invoke them as their definer.

- [ ] **Step 4: Apply and run the tests**

```bash
npx supabase db reset
npm test -- tests/rls/admin-functions.test.ts
```

Expected: PASS — 8 tests.

- [ ] **Step 5: Negative control on the admin check**

Temporarily remove `perform public.assert_admin();` from `approve_member`, reset, re-run.

Expected: "a non-admin cannot approve anyone" FAILS. If it still passes, the test is not reaching the function — **stop and report BLOCKED**. Restore, reset, confirm green, capture both outputs.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/0005_member_admin_functions.sql tests/rls/admin-functions.test.ts
git commit -m "feat: add administrative member functions with a last-admin guard"
```

---

## Task 3: Shared login route

**Files:**
- Create: `app/(public)/connexion/page.tsx`, `app/(public)/connexion/actions.ts`, `lib/auth-status.ts`, `tests/unit/auth-status.test.ts`
- Modify: `middleware.ts`, `next.config.ts`, `tests/e2e/auth.spec.ts`
- Delete: `app/admin/login/page.tsx`, `app/admin/actions.ts` (moved)

**Interfaces:**
- Consumes: `createServerClient()` from `lib/supabase/server.ts`.
- Produces: from `lib/auth-status.ts` — `type MemberStatus = 'pending' | 'approved' | 'suspended'` and `destinationFor(input: { status: MemberStatus | null; hasProfileDetails: boolean; emailConfirmed: boolean }): string`. From `app/(public)/connexion/actions.ts` — `signIn(formData: FormData)`, `signOut()`.

Login stops being admin-only the moment members can log in, so it moves to `/connexion` with a permanent redirect from `/admin/login`.

- [ ] **Step 1: Write the failing unit test**

`destinationFor` is the single place deciding where an authenticated user belongs. Keeping it pure means the routing rules are testable without a browser.

Create `tests/unit/auth-status.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { destinationFor } from '@/lib/auth-status'

describe('destinationFor', () => {
  it('sends an unauthenticated visitor to the login page', () => {
    expect(destinationFor({ status: null, hasProfileDetails: false, emailConfirmed: false }))
      .toBe('/connexion')
  })

  it('sends a signed-up user with no details to the complement step', () => {
    expect(destinationFor({ status: 'pending', hasProfileDetails: false, emailConfirmed: true }))
      .toBe('/inscription/complement')
  })

  it('sends a completed pending user to the waiting page', () => {
    expect(destinationFor({ status: 'pending', hasProfileDetails: true, emailConfirmed: true }))
      .toBe('/compte/en-attente')
  })

  it('sends a pending user with an unconfirmed email to the waiting page', () => {
    expect(destinationFor({ status: 'pending', hasProfileDetails: true, emailConfirmed: false }))
      .toBe('/compte/en-attente')
  })

  it('sends a suspended member to the waiting page', () => {
    expect(destinationFor({ status: 'suspended', hasProfileDetails: true, emailConfirmed: true }))
      .toBe('/compte/en-attente')
  })

  it('lets an approved member through', () => {
    expect(destinationFor({ status: 'approved', hasProfileDetails: true, emailConfirmed: true }))
      .toBeNull()
  })

  it('requires the complement step even when details are missing on an approved account', () => {
    expect(destinationFor({ status: 'approved', hasProfileDetails: false, emailConfirmed: true }))
      .toBe('/inscription/complement')
  })
})
```

Note the return type is `string | null` — `null` means "no redirect, let them through". Adjust the `Produces` signature accordingly when you implement.

- [ ] **Step 2: Run and confirm it fails**

Run: `npm test -- tests/unit/auth-status.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/auth-status"`.

- [ ] **Step 3: Implement `lib/auth-status.ts`**

```ts
export type MemberStatus = 'pending' | 'approved' | 'suspended'

export type AuthContext = {
  status: MemberStatus | null
  hasProfileDetails: boolean
  emailConfirmed: boolean
}

/**
 * Where an authenticated user belongs, or null to let them through.
 * Suspended members share the waiting page with pending ones: it explains
 * their situation and offers the club's contact details, which is more
 * useful than a dead end.
 */
export function destinationFor(context: AuthContext): string | null {
  if (context.status === null) return '/connexion'
  if (!context.hasProfileDetails) return '/inscription/complement'
  if (context.status !== 'approved') return '/compte/en-attente'
  return null
}
```

- [ ] **Step 4: Run and confirm it passes**

Run: `npm test -- tests/unit/auth-status.test.ts`
Expected: PASS — 7 tests.

- [ ] **Step 5: Move the login page**

Move `app/admin/login/page.tsx` to `app/(public)/connexion/page.tsx` with `git mv` so history is preserved, and `app/admin/actions.ts` to `app/(public)/connexion/actions.ts`. Update every import of `signIn` / `signOut` — `components/admin/AdminNav.tsx` and `app/admin/layout.tsx` both use them.

Keep the deliberately vague error ("Identifiants incorrects.") — naming which field was wrong lets someone enumerate accounts.

Add below the submit button, in French: a link to `/inscription` ("Pas encore de compte ? Demander un accès") and one to `/mot-de-passe/reinitialisation` ("Mot de passe oublié ?"). Both routes arrive in later tasks; the links can exist now.

- [ ] **Step 6: Add the redirect**

In `next.config.ts`'s `redirects()`:

```ts
{ source: '/admin/login', destination: '/connexion', permanent: true },
```

- [ ] **Step 7: Update the middleware matcher**

`middleware.ts` currently matches `/admin/:path*` and redirects unauthenticated requests to `/admin/login`. Change the redirect target to `/connexion`, and extend the matcher to cover the new authenticated routes:

```ts
export const config = {
  matcher: ['/admin/:path*', '/compte/:path*', '/inscription/complement', '/connexion'],
}
```

`/inscription` and the password-reset routes stay public — a signed-out visitor must be able to reach them.

`/connexion` is matched, but only so an **already-authenticated** visitor can be redirected away from it; a signed-out visitor must still reach it normally:

```ts
if (request.nextUrl.pathname === '/connexion') {
  if (!user) return response
  // Home rather than /admin/articles: middleware cannot tell a publisher
  // from a plain member without a query per request, and sending a member
  // to the admin would bounce them straight off the gate into
  // "Accès réservé". The header nav gets publishers to /admin in one click.
  const url = request.nextUrl.clone()
  url.pathname = '/'
  return NextResponse.redirect(url)
}
```

- [ ] **Step 8: Update the e2e specs**

`tests/e2e/auth.spec.ts` navigates to `/admin/login` and asserts redirects there. Update those to `/connexion`, and add:

```ts
test('the old admin login path redirects to the shared login', async ({ page }) => {
  await page.goto('/admin/login')
  await expect(page).toHaveURL(/\/connexion$/)
})
```

Do not weaken any existing assertion — only change the paths.

- [ ] **Step 9: Verify and commit**

Run: `npm test && npx supabase db reset && npm run test:e2e && npm run lint && npm run typecheck && npm run build`

```bash
git add -A
git commit -m "feat: move login to a shared /connexion route"
```

---

## Task 4: Signup, the complement step, and the waiting page

**Files:**
- Create: `app/(public)/inscription/page.tsx`, `app/(public)/inscription/actions.ts`, `app/(public)/inscription/complement/page.tsx`, `app/(public)/compte/en-attente/page.tsx`, `tests/e2e/signup.spec.ts`
- Modify: `app/admin/layout.tsx`

**Interfaces:**
- Consumes: `destinationFor` (Task 3), `createServerClient()`, `profiles.status` / `signup_message`.
- Produces: from `app/(public)/inscription/actions.ts` — `signUp(formData: FormData)` and `completeProfile(formData: FormData)`.

- [ ] **Step 1: Write the failing e2e**

Create `tests/e2e/signup.spec.ts`:

```ts
import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

const EMAIL = `inscription-${Date.now()}@example.test`
const PASSWORD = 'motdepasse-de-test-42'

test.afterAll(async () => {
  const { data } = await admin.auth.admin.listUsers()
  const user = data.users.find((u) => u.email === EMAIL)
  if (user) await admin.auth.admin.deleteUser(user.id)
})

test('signing up leads to the complement step, then the waiting page', async ({ page }) => {
  await page.goto('/inscription')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: "Demander un accès" }).click()

  await expect(page).toHaveURL(/\/inscription\/complement/)

  await page.getByLabel('Nom complet').fill('Jeanne Testeuse')
  await page.getByLabel(/présentez-vous/i).fill('Licence 123456, je tire le mardi soir.')
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click()

  await expect(page).toHaveURL(/\/compte\/en-attente/)
  await expect(page.getByRole('heading', { name: /en attente/i })).toBeVisible()
})

test('the complement step cannot be skipped', async ({ page }) => {
  await page.goto('/compte/en-attente')
  await expect(page).toHaveURL(/\/inscription\/complement/)
})

test('a pending member cannot reach the admin', async ({ page }) => {
  await page.goto('/admin/articles')
  await expect(page).not.toHaveURL(/\/admin\/articles/)
})
```

The second test runs while the first test's session is still active in the same worker, so the user exists with details already filled — meaning it would pass vacuously. **Give it its own fresh signup** that stops before the complement step, or move it to a separate spec file with its own fixture. Say in your report which you chose and why the assertion genuinely bites.

- [ ] **Step 2: Run and confirm it fails**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/signup.spec.ts`
Expected: FAIL — `/inscription` does not exist.

- [ ] **Step 3: Implement the signup action**

`app/(public)/inscription/actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'

export async function signUp(formData: FormData) {
  const supabase = await createServerClient()

  const email = String(formData.get('email') ?? '').trim()
  const password = String(formData.get('password') ?? '')

  if (!email || !password) {
    return { error: 'Adresse e-mail et mot de passe sont obligatoires.' }
  }

  const { error } = await supabase.auth.signUp({ email, password })

  // Deliberately vague, like the login error: a distinct "already
  // registered" message would let someone test which addresses have
  // accounts.
  if (error) {
    return { error: "La demande n'a pas pu être enregistrée. Vérifiez l'adresse saisie." }
  }

  redirect('/inscription/complement')
}

export async function completeProfile(formData: FormData) {
  const supabase = await createServerClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/connexion')

  const displayName = String(formData.get('displayName') ?? '').trim()
  const message = String(formData.get('message') ?? '').trim()

  if (!displayName) return { error: 'Le nom est obligatoire.' }
  if (!message) return { error: 'Merci de vous présenter en quelques mots.' }

  const { error } = await supabase
    .from('profiles')
    .update({ display_name: displayName, signup_message: message })
    .eq('id', user.id)

  if (error) return { error: "L'enregistrement a échoué." }

  redirect('/compte/en-attente')
}
```

`completeProfile` writes `display_name` and `signup_message`. `authenticated` has `grant update (display_name)` from the original build — **you must extend it to include `signup_message`** in a small migration, and only those two columns. Do not add `status` or `role`.

- [ ] **Step 4: Implement the three pages**

`app/(public)/inscription/page.tsx` — a client component using `useActionState` with `signUp`, following the idiom in `app/(public)/connexion/page.tsx`. Labelled `Adresse e-mail` and `Mot de passe` fields, submit button "Demander un accès", `role="alert"` for errors, and a line explaining that access is granted by the club after review.

`app/(public)/inscription/complement/page.tsx` — same idiom with `completeProfile`. Fields `Nom complet` and a textarea labelled so that `getByLabel(/présentez-vous/i)` matches, with helper text via `aria-describedby` explaining what helps the club identify them (licence number, who introduced them, which session they attend).

`app/(public)/compte/en-attente/page.tsx` — a server component that reads the user and their profile, then renders one of three states in French: email not yet confirmed (check your inbox), pending review, or suspended (contact the club). Include the club's phone number, `06 58 41 62 61`, as it appears in `app/(public)/contacts/page.tsx`. Do not invent any other contact detail.

- [ ] **Step 5: Enforce the routing**

Apply `destinationFor` in `app/(public)/compte/en-attente/page.tsx` and `app/(public)/inscription/complement/page.tsx` so each redirects when the user does not belong there — a completed pending user visiting `/inscription/complement` goes to the waiting page, and vice versa.

`app/admin/layout.tsx` was corrected in Task 1 to call `is_publisher()` via RPC rather than computing the gate from `role` alone. Do not add a second check — verify the existing one still denies pending and suspended users, and say in your report how you verified it.

- [ ] **Step 6: Run the tests and confirm they pass**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/signup.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 7: Verify and commit**

Run: `npm test && npm run lint && npm run typecheck && npm run build`

```bash
git add -A
git commit -m "feat: add signup with a completion step and a waiting page"
```

---

## Task 5: Google sign-in

**Files:**
- Create: `app/auth/callback/route.ts`, `components/auth/GoogleButton.tsx`
- Modify: `app/(public)/connexion/page.tsx`, `app/(public)/inscription/page.tsx`, `.env.example`, `docs/HANDOFF.md`

**Interfaces:**
- Consumes: `createServerClient()`, `createBrowserClient()`.
- Produces: `GET /auth/callback` exchanging an OAuth code for a session; `<GoogleButton label={string} />`.

Google's own OAuth flow is **not** end-to-end tested — a test depending on Google's login page fails for reasons unrelated to this code. The callback's error path is tested; the happy path is verified by hand once, during deployment.

- [ ] **Step 1: Write the failing callback test**

Add to `tests/e2e/signup.spec.ts`:

```ts
test('the OAuth callback fails gracefully without a valid code', async ({ page }) => {
  await page.goto('/auth/callback?error=access_denied')
  await expect(page).toHaveURL(/\/connexion/)
  await expect(page.getByRole('alert')).toContainText(/connexion/i)
})

test('the OAuth callback rejects a bogus code', async ({ page }) => {
  await page.goto('/auth/callback?code=not-a-real-code')
  await expect(page).toHaveURL(/\/connexion/)
})
```

- [ ] **Step 2: Run and confirm it fails**

Run: `npm run test:e2e -- tests/e2e/signup.spec.ts`
Expected: FAIL — `/auth/callback` returns 404.

- [ ] **Step 3: Implement the callback**

`app/auth/callback/route.ts`:

```ts
import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { destinationFor, getAuthContext } from '@/lib/auth-status'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl
  const code = searchParams.get('code')

  const fail = (reason: string) =>
    NextResponse.redirect(`${origin}/connexion?erreur=${reason}`)

  if (!code) return fail('oauth')

  const supabase = await createServerClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) return fail('oauth')

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('oauth')

  const destination = destinationFor(await getAuthContext(supabase, user))

  return NextResponse.redirect(`${origin}${destination ?? '/'}`)
}
```

**Use `getAuthContext` — do not re-derive the context here.** It was extracted
in Task 4 (`lib/auth-status.ts`) for this callback specifically. Deriving
`hasProfileDetails` from `display_name && signup_message`, as an earlier draft
of this plan did, is wrong twice over: `handle_new_user()` always sets
`display_name` (falling back to the email's local part), and `approve_member()`
nulls `signup_message` on approval — so every approved member would be bounced
back to `/inscription/complement` forever. The durable signal is
`signup_message !== null || approved_at !== null`, which `getAuthContext`
already encapsulates.

A Google user arrives with a `display_name` from Google metadata but no
`signup_message` and no `approved_at`, so `destinationFor` routes them to the
complement step — which is exactly why that step exists separately from the
signup form.

- [ ] **Step 4: Render the error on the login page**

`app/(public)/connexion/page.tsx` reads `?erreur=oauth` and shows, in `role="alert"`: "La connexion avec Google a échoué. Réessayez ou utilisez votre adresse e-mail et votre mot de passe." Do not surface the raw provider error.

That page is a **client** component (`'use client'`, `useActionState`), so reading the query string means `useSearchParams()` — which opts the route into client-side rendering and fails the build unless the part that calls it sits inside a `<Suspense>` boundary. Either wrap the form in `<Suspense>` or split the alert into a small client child. Step 8's `npm run build` is what catches this; do not skip it.

Only `erreur=oauth` renders a message. Any other value renders nothing — the parameter is attacker-controllable, and mapping it to arbitrary text would put chosen content on the club's login page.

- [ ] **Step 5: Implement the button**

`components/auth/GoogleButton.tsx`, a client component:

```tsx
'use client'

import { createBrowserClient } from '@/lib/supabase/client'

export function GoogleButton({ label }: { label: string }) {
  async function signInWithGoogle() {
    const supabase = createBrowserClient()
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    })
  }

  return (
    <button
      type="button"
      onClick={signInWithGoogle}
      className="label-caps w-full rounded-sm border border-foret/25 px-6 py-3 font-semibold text-foret hover:border-laiton"
    >
      {label}
    </button>
  )
}
```

Add it to both the login page (label "Continuer avec Google") and the signup page (same label — from the user's side the two are the same action, and Google decides whether it is a registration).

**Known exposure, closed in Task 6's step 12.** `window.location.origin` means the `redirectTo` host is whatever host the visitor used. GoTrue validates it against `site_url` plus `additional_redirect_urls`; on a non-matching host it silently drops the path and returns the bare origin, so the code is never exchanged and the visitor lands on the home page signed out, with no error shown anywhere. Reaching the local app on `localhost:3000` rather than `127.0.0.1:3000` reproduces this. The allowlist must cover every host the site is served on, locally and on the hosted project.

- [ ] **Step 6: Document the deployment steps**

Add to `docs/HANDOFF.md` a section covering: creating a Google Cloud OAuth client, the consent screen, the authorised redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`, and enabling the Google provider in Supabase with the client ID and secret. State plainly that Google sign-in does nothing until this is done, and that it cannot be tested locally without it.

- [ ] **Step 7: Run the tests and confirm they pass**

Run: `npm run test:e2e -- tests/e2e/signup.spec.ts`
Expected: PASS — 5 tests.

- [ ] **Step 8: Verify and commit**

Run: `npm test && npm run lint && npm run typecheck && npm run build`

```bash
git add -A
git commit -m "feat: add Google sign-in with a callback route"
```

---

## Task 6: Password reset

**Files:**
- Create: `app/(public)/mot-de-passe/reinitialisation/page.tsx`, `app/(public)/mot-de-passe/nouveau/page.tsx`, `app/(public)/mot-de-passe/actions.ts`, `tests/e2e/password-reset.spec.ts`
- Modify: `docs/HANDOFF.md`

**Interfaces:**
- Consumes: `createServerClient()`.
- Produces: `requestReset(formData: FormData)` and `setNewPassword(formData: FormData)`.

- [ ] **Step 1: Write the failing e2e**

The security property here is that the form must not reveal which addresses have accounts.

Create `tests/e2e/password-reset.spec.ts`:

```ts
import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

const KNOWN = `reset-known-${Date.now()}@example.test`
let knownId: string

test.beforeAll(async () => {
  const { data, error } = await admin.auth.admin.createUser({
    email: KNOWN, password: 'motdepasse-de-test-42', email_confirm: true,
  })
  if (error) throw error
  knownId = data.user.id
})

test.afterAll(async () => {
  if (knownId) await admin.auth.admin.deleteUser(knownId)
})

async function submit(page: import('@playwright/test').Page, email: string) {
  await page.goto('/mot-de-passe/reinitialisation')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByRole('button', { name: 'Envoyer le lien' }).click()
  return page.locator('form').getByRole('status').textContent()
}

test('a known and an unknown address produce identical responses', async ({ page }) => {
  const known = await submit(page, KNOWN)
  const unknown = await submit(page, `reset-unknown-${Date.now()}@example.test`)

  expect(known?.trim()).toBeTruthy()
  expect(known?.trim()).toBe(unknown?.trim())
})

test('the confirmation does not state whether an account exists', async ({ page }) => {
  const message = await submit(page, KNOWN)
  expect(message).toMatch(/si un compte existe/i)
})
```

Scope the `getByRole('status')` to `form` — Next's route announcer also carries a live-region role, a collision already hit twice in this project.

- [ ] **Step 2: Run and confirm it fails**

Run: `npm run test:e2e -- tests/e2e/password-reset.spec.ts`
Expected: FAIL — the route does not exist.

- [ ] **Step 3: Implement the actions**

`app/(public)/mot-de-passe/actions.ts`:

```ts
'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'

const NEUTRAL =
  "Si un compte existe avec cette adresse, un e-mail de réinitialisation vient d'être envoyé."

export async function requestReset(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim()
  if (!email) return { error: 'Adresse e-mail obligatoire.' }

  const supabase = await createServerClient()
  const origin = (await headers()).get('origin') ?? ''

  // The result is deliberately ignored. Reporting whether the address is
  // registered would turn this form into a way to test which of the club's
  // members have accounts.
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/mot-de-passe/nouveau`,
  })

  return { sent: NEUTRAL }
}

export async function setNewPassword(formData: FormData) {
  const password = String(formData.get('password') ?? '')
  const confirmation = String(formData.get('confirmation') ?? '')

  if (password.length < 8) {
    return { error: 'Le mot de passe doit contenir au moins 8 caractères.' }
  }
  if (password !== confirmation) {
    return { error: 'Les deux mots de passe ne correspondent pas.' }
  }

  const supabase = await createServerClient()
  const { error } = await supabase.auth.updateUser({ password })

  if (error) {
    return {
      error:
        "Ce lien de réinitialisation n'est plus valide. Demandez-en un nouveau.",
    }
  }

  redirect('/connexion?reinitialise=1')
}
```

- [ ] **Step 4: Implement the two pages**

Both client components using `useActionState`, following the login page's idiom. The request page has one labelled `Adresse e-mail` field, a submit button "Envoyer le lien", and renders the neutral confirmation in `role="status"`. The set page has `Nouveau mot de passe` and `Confirmer le mot de passe`, submit "Enregistrer", errors in `role="alert"`.

On `/connexion`, read `?reinitialise=1` and show a `role="status"` confirmation that the password was changed.

- [ ] **Step 5: Document the SMTP requirement**

Add to `docs/HANDOFF.md`, prominently: Supabase must be pointed at Resend via custom SMTP, using the domain already verified for the contact form. State the consequence plainly — the built-in service is rate-limited to a handful of messages per hour and sends from a shared domain, so resets get throttled or land in spam, and the member cannot report it because the broken thing is how you would contact them.

- [ ] **Step 6: Run the tests and confirm they pass**

Run: `npm run test:e2e -- tests/e2e/password-reset.spec.ts`
Expected: PASS — 2 tests.

Locally, Supabase captures outgoing mail rather than sending it — Mailpit is at `http://127.0.0.1:54324`. Use it to confirm by hand that a reset email is actually generated, and record what you saw.

- [ ] **Step 7: Verify and commit**

Run: `npm test && npm run lint && npm run typecheck && npm run build`

```bash
git add -A
git commit -m "feat: add password reset with a non-enumerable response"
```

### Correction after review — steps 8 to 13

The review of `f6ed34f` found two Critical defects, both originating in the
steps above rather than in the implementation. **Steps 1–7 as written produce a
password reset that cannot succeed and a set-password form with no gate.** The
following steps close both. They are written as an amendment rather than a
rewrite so the failure and its cause stay legible.

**What was wrong:**

1. **Nothing exchanged the recovery code.** GoTrue appends `?code=<uuid>` to the
   redirect target; only `app/auth/callback/route.ts` calls
   `exchangeCodeForSession`, and `/mot-de-passe/nouveau` is neither that route
   nor covered by the middleware matcher. A member following a valid, unused
   link arrived with no session and was told the link was invalid. Every reset
   would have failed this way, in production, silently — and the person who
   could report it is by definition the one who cannot log in.
2. **`setNewPassword` had no recovery gate.** Any signed-in member — or anyone
   holding a signed-in session, via a shared computer or a stolen cookie —
   could open `/mot-de-passe/nouveau` and change the password without
   re-authenticating, locking the owner out.
3. Separately, the redirect allowlist drops the path whenever the app is reached
   on a host that is not `site_url`'s. The review established this is a **host**
   mismatch (`localhost` vs `127.0.0.1`), not the scheme mismatch first
   reported, and that GoTrue in this CLI version **does** support `/**`
   wildcards despite the config comment saying *exact*. This also exposes Task
   5's Google callback, which builds its `redirectTo` from
   `window.location.origin`.

- [ ] **Step 8: Write the two failing tests first**

Both are the tests that would have caught the Criticals. Add to
`tests/e2e/password-reset.spec.ts`.

The first drives a **complete** reset and then proves the new password works.
Read the message from Mailpit's API (`http://127.0.0.1:54324/api/v1/messages`,
then `/api/v1/message/<id>`) and follow the link it actually contains — do not
construct the URL yourself, or the test will pass against a link no member ever
receives.

```ts
test('a member can complete a reset and sign in with the new password', async ({ page }) => {
  // request a reset for KNOWN, read the link out of Mailpit, follow it,
  // fill both password fields, submit, then sign in at /connexion with the
  // NEW password and assert the session is real.
})
```

The second proves the gate:

```ts
test('a normally signed-in member cannot change their password without a reset link', async ({ page }) => {
  // sign in with the ordinary password, go straight to /mot-de-passe/nouveau,
  // submit a new password, expect the invalid-link message, then assert the
  // ORIGINAL password still signs in.
})
```

The final assertion is the point. Asserting only that an error appeared would
pass even if the password had been changed.

- [ ] **Step 9: Run them and confirm they fail**

Run: `npm run test:e2e -- tests/e2e/password-reset.spec.ts`
Expected: both FAIL — the first because no session is established, the second
because the password is changed successfully.

- [ ] **Step 10: Route recovery through the callback**

Create `lib/recovery.ts`, so the route handler and the server action share one
definition instead of two string literals drifting apart:

```ts
export const RECOVERY_DESTINATION = '/mot-de-passe/nouveau'
export const RECOVERY_COOKIE = 'recuperation'
export const RECOVERY_COOKIE_PATH = '/mot-de-passe'
export const RECOVERY_COOKIE_MAX_AGE = 900 // 15 minutes
```

In `app/(public)/mot-de-passe/actions.ts`, send the reset through the callback:

```ts
redirectTo: `${origin}/auth/callback?next=${RECOVERY_DESTINATION}`,
```

In `app/auth/callback/route.ts`, handle the recovery case **before**
`destinationFor`:

```ts
const isRecovery = searchParams.get('next') === RECOVERY_DESTINATION
// ... after the exchange and the getUser() check:
if (isRecovery) {
  const response = NextResponse.redirect(`${origin}${RECOVERY_DESTINATION}`)
  response.cookies.set(RECOVERY_COOKIE, '1', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: RECOVERY_COOKIE_PATH,
    maxAge: RECOVERY_COOKIE_MAX_AGE,
  })
  return response
}
```

Two things about this, both deliberate:

- **`next` is compared against a constant, never used as a redirect target.**
  The redirect goes to `RECOVERY_DESTINATION`, a literal. Redirecting to
  whatever `next` contains would be an open redirect on a URL that arrives by
  email, which is the ideal delivery vehicle for one.
- **Recovery bypasses `destinationFor` on purpose.** A pending or suspended
  member must still be able to reset their password; routing them through
  `/compte/en-attente` would strand them. Resetting a password is not access.

When the exchange fails during recovery, redirect to `/connexion?erreur=lien`
with a message about the reset link, not `erreur=oauth` — telling someone whose
link expired that "la connexion avec Google a échoué" sends them to debug the
wrong thing.

- [ ] **Step 11: Gate `setNewPassword`**

```ts
const invalid = {
  error: "Ce lien de réinitialisation n'est plus valide. Demandez-en un nouveau.",
}

const cookieStore = await cookies()
if (cookieStore.get(RECOVERY_COOKIE)?.value !== '1') return invalid

const supabase = await createServerClient()
const { data: { user } } = await supabase.auth.getUser()
if (!user) return invalid

const { error } = await supabase.auth.updateUser({ password })
if (error) return invalid

cookieStore.set(RECOVERY_COOKIE, '', { path: RECOVERY_COOKIE_PATH, maxAge: 0 })
await supabase.auth.signOut()
redirect('/connexion?reinitialise=1')
```

Both conditions are required: the cookie proves a recovery link was followed,
the session proves it was valid. Neither alone is sufficient — the cookie
without a session cannot call `updateUser`, and a session without the cookie is
the ordinary signed-in member this gate exists to stop.

Clear the cookie and **sign out** on success. Signing out ends the recovery
session and forces one real login with the new password, which is also the
member's own confirmation that it worked. `redirect()` throws, so it must come
after both.

- [ ] **Step 12: Fix the redirect allowlist**

In `supabase/config.toml`:

```toml
additional_redirect_urls = ["http://127.0.0.1:3000/**", "http://localhost:3000/**"]
```

The existing `https://127.0.0.1:3000` entry is dead — nothing serves the local
app over TLS — and its presence is what made the truncation look like a scheme
problem. Wildcards are supported here; the neighbouring comment saying *exact*
is wrong, which the review verified empirically three ways.

Then `npx supabase stop && npx supabase start`. A `db reset` does not reload
auth configuration.

In `docs/HANDOFF.md`, state that the hosted project needs the production URL in
its **Redirect URLs** allowlist covering both `/auth/callback` and the reset
path, and that **Google sign-in and password reset both silently fail without
it** — the path is dropped, the code is never exchanged, and the member lands
on the home page as an anonymous visitor with no error anywhere.

- [ ] **Step 13: Verify and commit**

Run `npm run test:e2e -- tests/e2e/password-reset.spec.ts`, then the full
`npx supabase db reset && npm run test:e2e`, then
`npm test && npm run lint && npm run typecheck && npm run build`.

Confirm by hand at Mailpit that the link in the message now points at
`/auth/callback?next=/mot-de-passe/nouveau` with the path intact, and record
the exact URL.

```bash
git add -A
git commit -m "fix: exchange the recovery code and gate the set-password form"
```

### Second correction — steps 14 to 17

An opus review of `80b5f1a` confirmed both Criticals closed (verified by
attack, not by reading) and then got past the new gate. **The cookie design in
step 11 was mine and it was weak.**

`recuperation` holds the constant `'1'`. It is bound to nothing — not the user,
not the session, not the recovery code — and it is cleared only on a *successful*
password change. An abandoned recovery leaves it live at `path=/mot-de-passe`
for fifteen minutes, and any session arriving in that window inherits it. The
reviewer reproduced a password change on an unrelated account this way.

The realistic version is one person: a member clicks "mot de passe oublié",
opens the link, then remembers their password and signs in normally — the old
password still works during recovery, so this is a common path, not a contrived
one. Their account then sits in exactly the ungated state this fix exists to
prevent, on what may be a shared club machine.

**The session already carries the proof the cookie was standing in for.** A
session created by a recovery code has `amr: [{ method: 'recovery', … }]` in its
access token; an ordinary password login has `method: 'password'`. Gating on
that binds the authorisation to the real recovery session *and* to the user, and
it expires with the session rather than on a wall clock.

- [ ] **Step 14: Write the failing replay test**

Add to `tests/e2e/password-reset.spec.ts`. This is the reviewer's attack, and
the existing gate test does not cover it — it only exercises "no link was ever
followed", so nothing in the suite would catch a regression here.

```ts
test('an abandoned reset does not authorise a later ordinary session', async ({ page }) => {
  // 1. Request a reset for user V and open the link from Mailpit. Abandon it —
  //    do not submit the form.
  // 2. Sign out.
  // 3. Sign in, in the SAME browser context, as a different user B with an
  //    ordinary password.
  // 4. Go to /mot-de-passe/nouveau and submit a new password.
  // 5. Expect the invalid-link message, and assert out of band that B's
  //    ORIGINAL password still signs in.
})
```

Step 5 is the assertion that matters. Checking only for the message would pass
even if the password had changed.

- [ ] **Step 15: Run it and confirm it fails**

Expected: FAIL — B's password is changed by V's abandoned cookie.

- [ ] **Step 16: Replace the cookie with the session's own `amr`**

Delete the cookie entirely — do not keep it alongside the new check. Two gates
where one is unsound is not defence in depth; it is the unsound one still being
reachable.

In `setNewPassword`:

```ts
const { data } = await supabase.auth.getClaims()
const amr = data?.claims?.amr
const viaRecovery =
  Array.isArray(amr) &&
  amr.some((entry) => typeof entry === 'object' && entry?.method === 'recovery')

if (!viaRecovery) return INVALID_LINK
```

Then `updateUser`, then `signOut()`, then `redirect()`. The cookie set in
`app/auth/callback/route.ts` goes away; that branch keeps only the redirect to
`RECOVERY_DESTINATION`, and `lib/recovery.ts` keeps only
`RECOVERY_DESTINATION`.

**Verify `amr` is actually present in this stack before building on it.** The
reviewer observed it in a decoded `sb-*` token here, and `AMREntry` is in
`@supabase/auth-js`'s types, but `getClaims()` behaves differently for symmetric
and asymmetric signing keys. Print what it returns for a recovery session and
for a password session, confirm they differ as expected, and record both in the
report. **If `getClaims()` does not expose `amr` here, stop and report it — do
not substitute a different signal on your own judgement.**

- [ ] **Step 17: Separate the "same password" error**

`app/(public)/mot-de-passe/actions.ts` collapses every `updateUser` failure into
"ce lien n'est plus valide". The reachable case is GoTrue rejecting a password
identical to the current one — confirmed against the local stack. A member who
retypes their existing password is told their link expired; the new link says
the same thing, and nothing ever tells them the real problem.

```ts
if (error) {
  return error.code === 'same_password'
    ? { error: "Le nouveau mot de passe doit être différent de l'ancien." }
    : INVALID_LINK
}
```

Everything else still collapses into the generic message deliberately — raw
provider errors do not belong on the page.

Then run the full verification from step 13 and commit.

---

## Task 7: Member management screen

**Files:**
- Create: `app/admin/membres/page.tsx`, `app/admin/membres/actions.ts`, `components/admin/MemberTable.tsx`, `components/admin/PendingRequestCard.tsx`, `lib/members.ts`, `tests/e2e/member-admin.spec.ts`
- Modify: `components/admin/AdminNav.tsx`

**Interfaces:**
- Consumes: `approve_member` / `suspend_member` / `reinstate_member` / `set_member_role` (Task 2), `createServerClient()`.
- Produces: from `lib/members.ts` — `type MemberRow = { id: string; displayName: string; email: string; role: 'member'|'author'|'admin'; status: MemberStatus; signupMessage: string | null; createdAt: string }`, `listMembers(): Promise<{ pending: MemberRow[]; members: MemberRow[]; unavailable: boolean }>`. From `app/admin/membres/actions.ts` — `approve`, `suspend`, `reinstate`, `setRole`, `deleteMember`, each taking an id and returning `{ error: string } | void`.

`email` lives on `auth.users`, not `profiles`, so `listMembers` reads it with the service-role client — the same privileged path the contact rate limiter uses. It stays server-only.

### Correction before dispatch — this screen is admin-only, and nothing yet enforces that

`app/admin/layout.tsx` gates on **`is_publisher()`**, which is `role in ('author','admin')`. It is not an admin gate. Every page under `/admin` inherits only that.

So the screen as specified below would let an **author** open `/admin/membres` and read, through the service-role client, every member's email address and every applicant's introduction — bypassing the column grants and row policies Task 1 built, because the service role bypasses RLS by definition. The actions would refuse (each RPC calls `assert_admin()`), so nothing could be *changed*; but the read is the privacy problem, and this club's records are real people's contact details.

The fix is not to check `is_admin()` in the page. Pages get added, and the next one to call `listMembers` will not remember. **The check belongs inside `listMembers`, on the caller's own session, in the same function that reaches for the privileged client:**

```ts
export async function listMembers(): Promise<{
  pending: MemberRow[]
  members: MemberRow[]
  forbidden: boolean
  unavailable: boolean
}> {
  const empty = { pending: [], members: [] }

  // The caller's session, not the service role: is_admin() is the single
  // definition of "admin" and this must never drift from it. Checked here
  // rather than in the page because the privileged client is created here —
  // authorisation and privilege belong in the same place, or a future page
  // gets the second without the first.
  const caller = await createServerClient()
  const { data: isAdmin } = await caller.rpc('is_admin')
  if (!isAdmin) return { ...empty, forbidden: true, unavailable: false }

  // ...only now the service-role client
}
```

Fails closed: an RPC error yields `data` null, which is falsy, which forbids.

The page renders "Cette section est réservée aux administrateurs de la compagnie." for `forbidden`, distinct from the `unavailable` message. `AdminNav` shows the `Membres` link only to admins — an author should not be shown a door that refuses them.

**Add this test to step 1.** It is the one that would have caught the defect:

```ts
test('an author who is not an admin cannot read the member list', async ({ page }) => {
  // Sign in as a publisher created with createPublisher() from ./fixtures
  // (role 'author', status 'approved'), then go to /admin/membres.
  // Expect the reserved-to-admins message, and assert the page does NOT
  // contain any member's email address — that is the actual leak.
})
```

Asserting only that the refusal message appears is not enough; assert the email is absent.

### Two smaller corrections to the steps below

**`deleteMember` must report the state it actually left behind.** It suspends first (inheriting `assert_admin` and the last-admin guard), then deletes the auth user. If the delete fails, the person is left *suspended*, not deleted, and the plain "La suppression a échoué." hides that. Say so: "La suppression a échoué. Le compte a été suspendu mais n'a pas été supprimé." An admin who thinks a refusal deleted a pending applicant will not look again.

**Step 1's second test depends on the first one having run.** It asserts `Membres (1)` after adding one pending account, which only holds if the earlier test already approved the other one. That is exactly the non-idempotency that has misdiagnosed three problems in this project. Make it self-contained: count the pending profiles with the service-role client at that moment and assert the badge matches that number.

Also give each role `<select>` an accessible name including the member — `aria-label={`Rôle de ${displayName}`}` — rather than a bare "Rôle" repeated on every row, and have the test match it by regex within the row.

- [ ] **Step 1: Write the failing e2e**

Create `tests/e2e/member-admin.spec.ts`:

```ts
import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

const ADMIN_EMAIL = `mgmt-admin-${Date.now()}@example.test`
const PENDING_EMAIL = `mgmt-pending-${Date.now()}@example.test`
const PASSWORD = 'motdepasse-de-test-42'
const created: string[] = []

async function mk(email: string, status: string, role: string, name: string) {
  const { data, error } = await admin.auth.admin.createUser({
    email, password: PASSWORD, email_confirm: true,
  })
  if (error) throw error
  await admin.from('profiles')
    .update({ status, role, display_name: name, signup_message: 'Licence 123456.' })
    .eq('id', data.user.id)
  created.push(data.user.id)
  return data.user.id
}

test.beforeAll(async () => {
  await mk(ADMIN_EMAIL, 'approved', 'admin', 'Admin Test')
  await mk(PENDING_EMAIL, 'pending', 'member', 'Postulant Test')
})

test.afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id)
})

test.beforeEach(async ({ page }) => {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(ADMIN_EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/admin\/articles/)
})

test('a pending request appears with its introduction and can be approved', async ({ page }) => {
  await page.goto('/admin/membres')

  const card = page.getByRole('article').filter({ hasText: 'Postulant Test' })
  await expect(card).toBeVisible()
  await expect(card).toContainText('Licence 123456.')

  await card.getByRole('button', { name: 'Approuver' }).click()
  await expect(page.getByRole('status')).toContainText(/approuvé/i)

  await page.reload()
  await expect(page.getByRole('article').filter({ hasText: 'Postulant Test' })).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: 'Postulant Test' })).toBeVisible()
})

test('the pending count in the nav reflects reality', async ({ page }) => {
  await mk(`mgmt-extra-${Date.now()}@example.test`, 'pending', 'member', 'Autre Postulant')
  await page.goto('/admin/membres')
  await expect(page.getByRole('link', { name: /Membres \(1\)/ })).toBeVisible()
})

test('an admin cannot demote themselves when they are the last admin', async ({ page }) => {
  await page.goto('/admin/membres')

  const row = page.getByRole('row').filter({ hasText: 'Admin Test' })
  await row.getByLabel('Rôle').selectOption('member')

  await expect(page.getByRole('alert')).toContainText(/sans administrateur/i)

  await page.reload()
  await expect(page.getByRole('row').filter({ hasText: 'Admin Test' })).toContainText('admin')
})
```

The last test is the important one: it proves the database guard surfaces as a usable message rather than an unhandled error.

- [ ] **Step 2: Run and confirm it fails**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/member-admin.spec.ts`
Expected: FAIL — `/admin/membres` returns 404.

- [ ] **Step 3: Implement `lib/members.ts`**

```ts
import { createClient } from '@supabase/supabase-js'
import type { MemberStatus } from '@/lib/auth-status'

export type MemberRow = {
  id: string
  displayName: string
  email: string
  role: 'member' | 'author' | 'admin'
  status: MemberStatus
  signupMessage: string | null
  createdAt: string
}

/**
 * Email lives on auth.users, which is only reachable with the service role.
 * Server-only — never import this from a client component.
 */
function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

export async function listMembers(): Promise<{
  pending: MemberRow[]
  members: MemberRow[]
  unavailable: boolean
}> {
  const supabase = adminClient()

  const { data: profiles, error } = await supabase
    .from('profiles')
    .select('id, display_name, role, status, signup_message, created_at')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('listMembers failed:', error.message)
    return { pending: [], members: [], unavailable: true }
  }

  const { data: users } = await supabase.auth.admin.listUsers()
  const emailById = new Map(users?.users.map((u) => [u.id, u.email ?? '']) ?? [])

  const rows: MemberRow[] = (profiles ?? []).map((p) => ({
    id: p.id,
    displayName: p.display_name,
    email: emailById.get(p.id) ?? '',
    role: p.role as MemberRow['role'],
    status: p.status as MemberStatus,
    signupMessage: p.signup_message,
    createdAt: p.created_at,
  }))

  return {
    pending: rows.filter((r) => r.status === 'pending'),
    members: rows.filter((r) => r.status !== 'pending'),
    unavailable: false,
  }
}
```

`listUsers()` paginates and defaults to 50 per page. A club will not exceed that soon, but note the limit in a comment so nobody is surprised at 51 members.

- [ ] **Step 4: Implement the actions**

`app/admin/membres/actions.ts` — each calls its RPC and translates a raised exception into `{ error }`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { createClient } from '@supabase/supabase-js'

async function call(fn: string, args: Record<string, unknown>) {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc(fn, args)

  if (error) {
    // The database raises French messages for refusals (not an admin, last
    // admin, unknown role). Surface them; they are written for the reader.
    return { error: error.message }
  }

  revalidatePath('/admin/membres')
  revalidatePath('/admin', 'layout')
}

export async function approve(id: string) { return call('approve_member', { target: id }) }
export async function suspend(id: string) { return call('suspend_member', { target: id }) }
export async function reinstate(id: string) { return call('reinstate_member', { target: id }) }
export async function setRole(id: string, role: string) {
  return call('set_member_role', { target: id, new_role: role })
}
```

`deleteMember` cannot be an RPC — removing the auth user needs the service role:

```ts
export async function deleteMember(id: string) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée.' }

  // Authorisation and the last-admin guard both live in the database.
  // Calling suspend_member first is not a workaround — it is how this
  // action inherits both checks before using the privileged client.
  const guard = await supabase.rpc('suspend_member', { target: id })
  if (guard.error) return { error: guard.error.message }

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )

  const { error } = await admin.auth.admin.deleteUser(id)
  if (error) return { error: "La suppression a échoué." }

  revalidatePath('/admin/membres')
}
```

Deleting the auth user cascades to `profiles` (`on delete cascade` from the original schema). Posts keep their row but lose their author (`on delete set null`).

- [ ] **Step 5: Implement the screen and the nav badge**

`app/admin/membres/page.tsx` renders `PendingRequestCard` for each pending request — name, email, date, the introduction, and Approuver / Refuser buttons — then `MemberTable` for the rest, with role select, status, and Suspendre / Réintégrer / Supprimer.

"Supprimer définitivement" needs a confirmation step naming the person, and warning that any articles they wrote will lose their byline.

When `listMembers` reports `unavailable`, render "La liste des membres est temporairement indisponible." rather than an empty table — an outage must not look like an empty club.

In `components/admin/AdminNav.tsx`, add a `Membres` link showing the pending count when it is above zero, as `Membres (3)`.

- [ ] **Step 6: Run the tests and confirm they pass**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/member-admin.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 7: Verify and commit**

Run: `npm test && npm run lint && npm run typecheck && npm run build`

```bash
git add -A
git commit -m "feat: add the member management screen"
```

### Correction after review — steps 8 to 13

An opus review of `1499cfa` attacked the authorisation architecture — invoking
all five server actions directly from author and pending sessions, and calling
the RPCs from PostgREST with the anon key — and it held everywhere. What it
found instead were a one-click irreversible deletion, an ungated privileged
function, and no coverage on the most dangerous action. Most of these trace to
the steps above.

**Record this first, because it justifies the whole design.** Under the
sabotaged build of the negative control, a *pending* member's response body
contained every member's email address while the screen visibly rendered only
"Accès réservé". Next renders a page in parallel with its layout, so
`app/admin/layout.tsx`'s early return **is not a data barrier — it only hides
pixels.** Gating inside `listMembers`, beside the privileged client, is the only
thing standing between an author and this club's contact list. Never move that
check up into a layout or a page.

- [ ] **Step 8: Confirm before any deletion, not just the one labelled "Supprimer"**

`components/admin/PendingRequestCard.tsx` — `Refuser` calls `deleteMember`
directly. It destroys a real applicant's account and their written introduction,
irrecoverably, on one click, with no confirmation, no naming of the person, and
no success message — sitting beside `Approuver` in the same row. `MemberTable`
has the full confirm-and-warn flow for the identical operation.

The requirement was always about the operation, not the button label. Give
`Refuser` the same confirmation, naming the applicant, and a status message
afterwards.

- [ ] **Step 9: Gate `countPending`, and fix its docstring**

`lib/members.ts` — `countPending()` creates the service-role client with no
`is_admin()` check. Not exploitable today (it is not a server action, appears in
no client chunk, and its one caller gates on `is_admin` first), but it is
exactly the privilege-without-authorisation split this task was corrected to
prevent, and the docstring **argues for leaving it that way** while also naming
the wrong call site. Add the same check `listMembers` uses, and rewrite the
comment to describe what the code does.

- [ ] **Step 10: Test the destructive path**

`deleteMember`, `suspend` and `reinstate` have no coverage at all. The action
that reaches `auth.admin.deleteUser` and cascades a person out of the database
is the one nothing guards against regression: a refactor dropping the
`guard.error` early return, or reordering the guard after the privileged client,
leaves every existing test green while handing an author the ability to delete
members.

Add: refusing a pending applicant really removes the auth user; suspend then
reinstate round-trips; and **an author invoking `deleteMember` cannot delete
anyone** — assert the victim's auth user still exists afterwards, not merely
that an error came back.

- [ ] **Step 11: Put a floor on what the screen will print**

`app/admin/membres/actions.ts` returns `error.message` unconditionally, so any
internal database error renders verbatim in a `role="alert"`. The review got
`invalid input syntax for type uuid: "{"a":1}"` onto the page.

"Surface the database's French messages" was the right instruction and I stated
it too broadly. The refusals carry known SQLSTATEs — `insufficient_privilege`,
`no_data_found`, `check_violation` (see `0005`). Surface the message for those;
everything else becomes "L'action a échoué. Réessayez ou contactez un autre
administrateur." Raw provider text does not belong in front of a club volunteer.

- [ ] **Step 12: Stop `listUsers` failing silently**

`lib/members.ts` discards the error from `supabase.auth.admin.listUsers()`. If
GoTrue's admin API fails, every member renders with a blank email while the page
looks healthy — the same failure the `unavailable` branch exists to prevent, one
level down. Treat it as `unavailable`.

The 50-per-page default is documented but not handled. A *Compagnie d'Arc* will
pass 51 members: page through the results rather than truncating, or the members
past the first page silently show no email at all.

- [ ] **Step 13: Two smaller things, then verify and commit**

An admin can delete their own account (correctly — someone leaving the club
should not need another admin), but the confirmation reads in the third person
and gives no signal the target is you. Say so plainly when `member.id` is the
current user.

And `tests/e2e/member-admin.spec.ts`'s author test asserts on rendered text,
which cannot see data sitting in the flight payload — the exact shape the
sabotaged build exhibited. Assert against the response body from
`page.request.get('/admin/membres')`, and the `RSC: 1` variant.

Then the full verification from step 7 and one commit.

---

## Task 8: Signup notification

**Files:**
- Create: `lib/notify-admins.ts`, `supabase/migrations/0006_signup_notification_log.sql`
- Modify: `app/(public)/inscription/actions.ts`, `docs/HANDOFF.md`

**Interfaces:**
- Consumes: `sendContactMessage`-style Resend usage from `lib/email.ts`, `is_admin()`.
- Produces: `notifyAdminsOfSignup(): Promise<void>` — best-effort, never throws.

Signup is open to the internet, so a script could create hundreds of pending accounts. Without rate limiting that becomes hundreds of emails to the admins. The notification is therefore aggregating: at most one every fifteen minutes, stating how many requests are waiting.

### Correction before dispatch

**The migration is `0007_signup_notification_log.sql`, not `0006`.** `0006_signup_message_grant.sql` already exists. Applying two `0006`s is not a merge conflict you find later; it is a migration that never runs.

**The rate limit as written loses the race, under precisely the flood it exists to stop.** Counting recent rows and then deciding is check-then-act: at READ COMMITTED, a hundred concurrent signups all see zero recent notifications, and all hundred send. The same mistake as the last-admin guard in Task 2, in a different costume.

Make the claim atomic by giving the table a bucket key and letting the database arbitrate:

```sql
-- One row per fifteen-minute bucket. The primary key is the rate limit:
-- a concurrent second caller in the same bucket loses the insert rather
-- than racing a count, so a flood of signups produces one email per
-- bucket no matter how many arrive at once.
create table public.signup_notification_log (
  bucket timestamptz primary key,
  sent_at timestamptz not null default now()
);
```

The caller computes its bucket, `insert … on conflict (bucket) do nothing`, and sends **only if the insert returned a row**. Claim first, then send: a send failure then costs one silent bucket rather than reopening the flood, and the pending count in the admin nav — always exact — is the reliable channel anyway.

Fifteen-minute buckets mean the wait is 0–15 minutes rather than always 15. That is fine, and more predictable.

**Do not call `listUsers()` directly.** It pages at 50 by default, which is the bug Task 7's review already caught once. `lib/members.ts` now exports `listAllUserEmails()`, which pages properly — reuse it rather than reintroducing the same defect two files away.

**Send to each admin separately, not one message with every admin in `to:`.** A shared `to:` header puts every administrator's address in every other one's inbox. There are two to four of them; the cost is a loop.

Everything below is otherwise correct, including the explicit `grant` and the decision to notify on completion rather than on `signUp`.

- [ ] **Step 1: Write the migration**

`supabase/migrations/0006_signup_notification_log.sql`:

```sql
-- Records when admins were last told about pending signups, so a flood of
-- registrations cannot become a flood of email. RLS on with no policies:
-- only the service role touches it, like contact_rate_limit.
create table public.signup_notification_log (
  id uuid primary key default gen_random_uuid(),
  sent_at timestamptz not null default now()
);

alter table public.signup_notification_log enable row level security;

grant select, insert on public.signup_notification_log to service_role;
```

Note the explicit grant: CLI 2.110+ does not auto-expose new tables, and `contact_rate_limit` shipped without one — the rate limiter silently 403'd on every request until it was caught. Do not repeat that.

- [ ] **Step 2: Write the failing test**

Add to `tests/rls/member-access.test.ts`:

```ts
describe('signup_notification_log', () => {
  it('is unreachable by anonymous callers', async () => {
    const { error } = await anonClient().from('signup_notification_log').select('id')
    expect(error).not.toBeNull()
  })
})
```

- [ ] **Step 3: Implement `lib/notify-admins.ts`**

```ts
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'

const WINDOW_MINUTES = 15

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

/**
 * Best-effort: a failure here must never break a signup. The pending count
 * in the admin navigation is the reliable channel; this is the prompt.
 */
export async function notifyAdminsOfSignup(): Promise<void> {
  try {
    const supabase = adminClient()
    const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString()

    const { count: recent } = await supabase
      .from('signup_notification_log')
      .select('id', { count: 'exact', head: true })
      .gte('sent_at', since)

    if ((recent ?? 0) > 0) return

    const { count: pending } = await supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')

    const { data: admins } = await supabase
      .from('profiles')
      .select('id')
      .eq('role', 'admin')
      .eq('status', 'approved')

    if (!admins?.length) return

    const { data: users } = await supabase.auth.admin.listUsers()
    const recipients = users?.users
      .filter((u) => admins.some((a) => a.id === u.id))
      .map((u) => u.email!)
      .filter(Boolean) ?? []

    const apiKey = process.env.RESEND_API_KEY
    const from = process.env.CONTACT_SENDER
    if (!apiKey || !from || recipients.length === 0) return

    await new Resend(apiKey).emails.send({
      from,
      to: recipients,
      subject: `Compagnie d'Arc — ${pending} demande(s) d'accès en attente`,
      text:
        `${pending} demande(s) d'accès attendent votre validation.\n\n` +
        `Gérez-les depuis l'administration du site, section « Membres ».`,
    })

    await supabase.from('signup_notification_log').insert({})
  } catch (error) {
    console.error('notifyAdminsOfSignup failed:', (error as Error).message)
  }
}
```

- [ ] **Step 4: Call it from the completion step**

In `completeProfile` (Task 4), after the profile update succeeds and before the redirect, `await notifyAdminsOfSignup()`. Notify on **completion**, not on `signUp` — a half-finished registration has no name and is not yet actionable.

- [ ] **Step 5: Verify by hand**

With local Supabase running, complete a signup and check Mailpit at `http://127.0.0.1:54324` for the message. Then complete a second signup within fifteen minutes and confirm **no second email** is generated. Record both observations.

- [ ] **Step 6: Document**

Add to `docs/HANDOFF.md`: the notification goes to the addresses of approved admins, is rate-limited to one every fifteen minutes, and does nothing until `RESEND_API_KEY` and `CONTACT_SENDER` are set. The badge in the admin nav is always exact regardless.

- [ ] **Step 7: Verify and commit**

Run: `npm test && npx supabase db reset && npm run test:e2e && npm run lint && npm run typecheck && npm run build`

```bash
git add -A
git commit -m "feat: notify admins of pending signups, rate-limited"
```

### Correction after review — steps 8 to 11

An opus review of `4cb0f21` proved the atomic claim genuinely atomic — 25
parallel calls produced exactly one row and one send round — and confirmed the
grants, the approved-admins-only filter, the per-admin loop, and the failure
isolation for every error path it could force. Two Majors remain, both mine.

- [ ] **Step 8: Get the send out of the applicant's request**

Step 4 said `await notifyAdminsOfSignup()` before the redirect. Every *error*
path is handled; **latency is not.** Resend's SDK calls `fetch` with no
`AbortSignal` and no timeout, and the loop is sequential — so if the API hangs
rather than fails, four admins mean four hung round-trips, the function burns
its serverless budget, and the applicant gets a 504 **after their profile was
already written**. In the healthy case they simply wait on N API calls for an
email that is not for them.

Schedule it with `after()` from `next/server`, which this Next version
documents for exactly this — side effects that should not block the response,
explicitly valid in Server Functions. One line, and the failure mode goes away.

- [ ] **Step 9: Commit coverage for the send path**

The only test added asserts anon cannot select the log table. Nothing exercises
the bucket claim, the approved-admin filter, the recipient list, the loop, or
the subject.

"Resend cannot be observed locally" is true and was correctly reported rather
than faked — but it does not follow that the path is untestable. `vi.mock` on
`resend` drives the **real** function against the **real** local database with
no change to production code. Assert: one `send` per approved admin; `to` is a
string, not an array; the recipient set equals exactly the approved admins,
with **a pending admin, a suspended admin and an approved author seeded as
negative controls** — those are what catch a filter regression; `from` comes
from `CONTACT_SENDER`; and a second call in the same bucket sends nothing.

Without this, an edit that flips `.eq('status','approved')` or collapses the
loop into a shared `to:` — putting every administrator's address in every other
one's inbox — ships silently.

- [ ] **Step 10: Do not email a count you failed to read**

The pending-count error is discarded, and `pending ?? 0` then sends "0
demande(s) d'accès en attente". The review reproduced it by failing that one
request while every other stayed healthy. The claim is already burned, so
nothing corrects it for fifteen minutes.

Bail when the count errors, as the code already does correctly for the claim
and the user list. A silent bucket beats a misleading email. Log the `admins`
query error too — today it fails safe but silently, leaving an operator
debugging a quiet window with no signal.

- [ ] **Step 11: Gate `completeProfile` on status**

`complement/page.tsx` redirects an already-approved member away, but the server
action is a directly invokable POST and does not re-check, so an approved
member re-submitting it triggers a notification. The gap predates this commit;
what makes it worth closing now is that this change gave that path an outbound
side effect for the first time. Return early unless the caller's profile is
still `pending`.

Then the full verification from step 7 and one commit.

---

## Self-Review

**Spec coverage.**

| Spec section | Task |
|---|---|
| §3 Security posture | 1 (status + helpers), 4 (pending gate) |
| §4 Data model, helpers, grants, policies | 1 |
| §4 Admin writes as functions | 2 |
| §5 Routes | 3, 4, 5, 6, 7 |
| §6 Signup and approval flow | 4 |
| §7 Notification | 8 |
| §8 Google | 5 |
| §8 Password reset | 6 |
| §8 Email delivery (SMTP) | 6 Step 5 — documentation; the configuration itself is human-only |
| §9 Management screen, last-admin guard, deletion | 2 (guard), 7 (screen, deletion) |
| §10 Testing | throughout; negative controls in 1 Step 7 and 2 Step 5 |
| §11 Deployment steps | 5 Step 6, 6 Step 5, 8 Step 6 — all into `docs/HANDOFF.md` |
| §12 Cycle 2 | not implemented, by design |

Two gaps found and closed while reviewing: `completeProfile` writes `signup_message`, which needs a column grant that Task 1's migration did not include — Task 4 Step 3 now calls it out explicitly. And `signup_notification_log` needed an explicit `grant`, the exact omission that silently broke the contact rate limiter during the original build; Task 8 Step 1 names that precedent.

**Placeholder scan.** No `TBD`, `TODO`, or unspecified behaviour. Two steps deliberately ask the implementer to make and justify a choice rather than prescribing one — Task 4 Step 1 (how to stop the skip-test passing vacuously) and Task 7 Step 3 (the `listUsers` pagination note). Both state what must be reported.

**Type consistency.** `MemberStatus` is defined in Task 3 (`lib/auth-status.ts`) and imported by Tasks 4, 5 and 7. `MemberRow` is defined in Task 7 and used only there. `destinationFor` returns `string | null`, stated in Task 3's test and again in its `Produces` note. The RPC parameter names (`target`, `new_role`) match between the SQL in Task 2 and the calls in Task 7. `createMemberClient` is reused from the existing `tests/rls/helpers.ts` rather than redefined, with Task 1 Step 1 telling the implementer to adapt if the signature differs.

One inconsistency found and fixed: Task 3's `Produces` block originally gave `destinationFor` a `string` return, while the test asserts `null` for an approved member. Corrected to `string | null`.

