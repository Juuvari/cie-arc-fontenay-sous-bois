# Members' Area Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give approved members a way into the site — a members' area with their own profile and a directory of the other members.

**Architecture:** One migration adds five columns to `profiles` and two `security definer` functions. The directory is read through `list_directory()`, which nulls hidden fields in the projection and checks `is_approved_member()` internally, so no privacy decision is ever made in application code and the service-role key is never involved. The header's signed-in state is upgraded in the browser so the statically prerendered public pages stay static.

**Tech Stack:** Next.js App Router (Next 16.2.12), TypeScript, Tailwind v4 (CSS-first `@theme`), Supabase (Postgres + RLS + Auth), Vitest, Playwright.

## Global Constraints

- **This is not the Next.js in your training data.** Read the relevant guide under `node_modules/next/dist/docs/` before writing server actions, `cookies()`, `useSearchParams`, or client/server boundary code. `cookies()` is async here.
- All user-facing strings in **French**. Route segments in French.
- **Never invent club details** — no addresses, phone numbers, personal names, prices, or dates. Test fixtures use `@example.test`.
- Design tokens only (`app/globals.css`). No Tailwind arbitrary values, no `text-red-700`, no `bg-white`. Brass (`--laiton`) is **not** a small-text colour on light grounds; it is fine as a border.
- The service-role key is server-only. Never `NEXT_PUBLIC_*`, never imported by a client component, never passed to one as a prop.
- **Never edit an applied migration.** Schema changes are new migrations.
- Before any e2e run: `npx supabase db reset`, then run with `--workers=1`. If Kong returns 502s, `npx supabase stop && npx supabase start`. `reuseExistingServer` can serve a stale build — restart the server after changing source.
- Baselines at the start of this plan: **153 unit/RLS, 57 e2e**.
- After any migration, regenerate types: `npm run types:db`.

---

## File Structure

**Created:**

| File | Responsibility |
|---|---|
| `supabase/migrations/0008_member_directory.sql` | Columns, grants, `set_member_titles`, `list_directory` |
| `lib/club-titles.ts` | Slug ↔ French label maps for both title groups. The only place labels live |
| `lib/directory.ts` | `listDirectory()` — calls the RPC with the caller's session |
| `app/(public)/espace-membres/layout.tsx` | Approved-member gate |
| `app/(public)/espace-membres/page.tsx` | Landing |
| `app/(public)/espace-membres/annuaire/page.tsx` | Directory list |
| `app/(public)/espace-membres/annuaire/[id]/page.tsx` | One member |
| `app/(public)/espace-membres/profil/page.tsx` | Own profile |
| `app/(public)/espace-membres/profil/actions.ts` | `updateProfile` |
| `components/layout/AccountControl.tsx` | The client-side header upgrade |
| `tests/rls/directory.test.ts` | The security-critical tests |
| `tests/unit/club-titles.test.ts` | Label/slug coverage |
| `tests/e2e/members-area.spec.ts` | Directory, profile, navigation |

**Modified:** `components/layout/SiteNav.tsx`, `components/layout/MobileMenu.tsx`, `components/admin/MemberTable.tsx`, `app/admin/membres/actions.ts`, `lib/members.ts`, `tests/e2e/fixtures.ts`, `lib/supabase/types.ts` (regenerated).

`/espace-membres` lives under `app/(public)/` deliberately: it keeps the site header and footer, unlike `/admin`, which has no chrome. Explicit routes take precedence over the `[...slug]` MDX catch-all already in that group.

---

## Task 1: Schema, titles function, directory function

**Files:**
- Create: `supabase/migrations/0008_member_directory.sql`, `tests/rls/directory.test.ts`
- Modify: `lib/supabase/types.ts` (regenerated, not hand-edited)

**Interfaces:**
- Consumes: `is_admin()`, `is_approved_member()`, `assert_admin()`, `assert_member_exists(uuid)` — all from `0005_member_admin_functions.sql`.
- Produces: `list_directory()` returning `(id uuid, display_name text, bureau_role text, titre text, email text, phone text)`; `set_member_titles(target uuid, new_bureau_role text, new_titre text) returns void`. Columns `profiles.phone`, `profiles.phone_public`, `profiles.email_public`, `profiles.bureau_role`, `profiles.titre`.

- [ ] **Step 1: Write the migration**

`supabase/migrations/0008_member_directory.sql`:

```sql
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
```

- [ ] **Step 2: Apply it and regenerate types**

```bash
npx supabase db reset
npm run types:db
```

Expected: the reset applies eight migrations with no error, and `lib/supabase/types.ts` gains `list_directory` and `set_member_titles` under `Functions`.

- [ ] **Step 3: Verify the `auth.users` join actually works**

This is the riskiest assumption in the whole plan. A `security definer` function owned by `postgres` should be able to read `auth.users`, but if the migration runs as another role it will not, and the failure is a permission error at call time rather than at migration time.

```bash
npx supabase db reset >/dev/null 2>&1
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -c "select proname, proowner::regrole, prosecdef from pg_proc where proname = 'list_directory';"
```

Expected: owner `postgres`, `prosecdef` `t`. **If the owner is anything else, stop and report it** — do not work around it by adding the service role to the read path.

- [ ] **Step 4: Write the failing RLS tests**

Create `tests/rls/directory.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { anonClient, createMemberClient, deleteUser, serviceClient } from './helpers'

async function approvedMember() {
  const { client, userId } = await createMemberClient()
  await serviceClient()
    .from('profiles')
    .update({ status: 'approved', approved_at: new Date().toISOString() })
    .eq('id', userId)
  return { client, userId }
}

describe('list_directory', () => {
  // Both of the next two tests seed a genuine approved member first, and
  // that bystander is the entire point. Without one, the table holds only
  // the unauthorised caller, so list_directory's `p.status = 'approved'`
  // filter returns [] on its own — and the test passes just as happily
  // with is_approved_member() stripped from the WHERE. It would assert
  // "nothing exists to return", not "the gate refused me". The step 6
  // negative control caught exactly that, which is what it is for.
  it('returns nothing to a pending member even when the directory is not empty', async () => {
    const bystander = await approvedMember()
    // createMemberClient leaves status at its 'pending' default.
    const { client, userId } = await createMemberClient()
    try {
      const { data, error } = await client.rpc('list_directory')
      expect(error).toBeNull()
      expect(data).toEqual([])
    } finally {
      await deleteUser(userId)
      await deleteUser(bystander.userId)
    }
  })

  it('returns nothing to a suspended member even when the directory is not empty', async () => {
    const bystander = await approvedMember()
    const { client, userId } = await approvedMember()
    await serviceClient().from('profiles').update({ status: 'suspended' }).eq('id', userId)
    try {
      const { data } = await client.rpc('list_directory')
      expect(data).toEqual([])
    } finally {
      await deleteUser(userId)
      await deleteUser(bystander.userId)
    }
  })

  it('cannot be executed by an anonymous caller', async () => {
    const { error } = await anonClient().rpc('list_directory')
    expect(error).not.toBeNull()
  })

  it('nulls a hidden phone for other members and keeps a shared email', async () => {
    const reader = await approvedMember()
    const subject = await approvedMember()
    await serviceClient()
      .from('profiles')
      .update({
        display_name: 'Sujet Annuaire',
        phone: '0000000000',
        phone_public: false,
        email_public: true,
      })
      .eq('id', subject.userId)

    try {
      const { data } = await reader.client.rpc('list_directory')
      const row = data?.find((r: { id: string }) => r.id === subject.userId)

      expect(row).toBeTruthy()
      // The assertion that matters: absent from the payload, not merely
      // absent from a rendered page.
      expect(row.phone).toBeNull()
      expect(row.email).toContain('@example.test')
    } finally {
      await deleteUser(reader.userId)
      await deleteUser(subject.userId)
    }
  })

  // The two tests below cover the other half of the projection. Without
  // them, replacing `case when p.email_public then u.email::text end` with
  // a bare `u.email::text` — publishing the address of every member who
  // opted out — leaves the whole suite green, and so does replacing the
  // phone CASE with `null::text`. Both mutations were demonstrated against
  // the first version of this file.
  it('nulls a hidden email for other members', async () => {
    const reader = await approvedMember()
    const subject = await approvedMember()
    await serviceClient()
      .from('profiles')
      .update({ email_public: false })
      .eq('id', subject.userId)

    try {
      const { data } = await reader.client.rpc('list_directory')
      const row = data?.find((r: { id: string }) => r.id === subject.userId)
      expect(row).toBeTruthy()
      expect(row.email).toBeNull()
    } finally {
      await deleteUser(reader.userId)
      await deleteUser(subject.userId)
    }
  })

  it('returns a shared phone to other members', async () => {
    const reader = await approvedMember()
    const subject = await approvedMember()
    await serviceClient()
      .from('profiles')
      .update({ phone: '0102030405', phone_public: true })
      .eq('id', subject.userId)

    try {
      const { data } = await reader.client.rpc('list_directory')
      const row = data?.find((r: { id: string }) => r.id === subject.userId)
      expect(row.phone).toBe('0102030405')
    } finally {
      await deleteUser(reader.userId)
      await deleteUser(subject.userId)
    }
  })

  it('omits members who are not approved', async () => {
    const reader = await approvedMember()
    const { userId: pendingId } = await createMemberClient()
    try {
      const { data } = await reader.client.rpc('list_directory')
      expect(data?.some((r: { id: string }) => r.id === pendingId)).toBe(false)
    } finally {
      await deleteUser(reader.userId)
      await deleteUser(pendingId)
    }
  })
})

describe('profile writes', () => {
  it('lets a member set their own phone and visibility', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { error } = await client
        .from('profiles')
        .update({ phone: '0102030405', phone_public: true })
        .eq('id', userId)
      expect(error).toBeNull()
    } finally {
      await deleteUser(userId)
    }
  })

  it('does not let a member set their own titles, status or role', async () => {
    const { client, userId } = await approvedMember()
    try {
      for (const payload of [
        { bureau_role: 'capitaine' },
        { titre: 'roy' },
        { status: 'approved' },
        { role: 'admin' },
      ]) {
        const { error } = await client.from('profiles').update(payload).eq('id', userId)
        expect(error, `expected ${JSON.stringify(payload)} to be refused`).not.toBeNull()
      }
    } finally {
      await deleteUser(userId)
    }
  })
})

describe('set_member_titles', () => {
  it('refuses a caller who is not an admin', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { error } = await client.rpc('set_member_titles', {
        target: userId,
        new_bureau_role: 'capitaine',
        new_titre: null,
      })
      expect(error?.message).toContain('administrateurs')
    } finally {
      await deleteUser(userId)
    }
  })

  it('accepts NULL to clear a title and rejects an unknown value', async () => {
    const { client, userId } = await approvedMember()

    // Promote them with the service role, then call the function as
    // themselves. The service role cannot make this call: it holds no
    // execute grant (0008 grants it to `authenticated` only, following
    // 0005), and its JWT carries no `sub`, so auth.uid() is null and
    // is_admin() is false. The session established before the promotion is
    // still the right caller — is_admin() reads the profiles row at call
    // time, not a claim baked into the token.
    await serviceClient().from('profiles').update({ role: 'admin' }).eq('id', userId)

    try {
      const cleared = await client.rpc('set_member_titles', {
        target: userId,
        new_bureau_role: null,
        new_titre: null,
      })
      expect(cleared.error).toBeNull()

      const rejected = await client.rpc('set_member_titles', {
        target: userId,
        new_bureau_role: 'grand-manitou',
        new_titre: null,
      })
      expect(rejected.error?.message).toContain('Fonction inconnue')
    } finally {
      await deleteUser(userId)
    }
  })
})
```

- [ ] **Step 5: Run them and confirm they pass**

Run: `npm test -- tests/rls/directory.test.ts`
Expected: PASS — 11 tests. Total unit/RLS becomes **164**.

- [ ] **Step 6: Run the negative control**

This is a temporary local edit followed by a reset and a restore — it is **not** an exception to the Global Constraint against editing applied migrations, which is about amending a migration that has shipped. Nothing here is committed in the broken state.

Edit `0008` to remove `and public.is_approved_member()` from `list_directory`'s `WHERE`, then:

```bash
npx supabase db reset && npm test -- tests/rls/directory.test.ts
```

Expected: **FAIL** — both "even when the directory is not empty" tests fail, because the bystander they seed now comes back to a caller who should see nothing.

If they still pass, the tests are asserting the wrong thing — almost certainly that the directory is empty rather than that the gate refused. Report it rather than proceeding; a first attempt at this task failed the control for exactly that reason.

**Then run the control a second time, on the projection**, because the gate is not the only thing that can silently stop working. Replace `case when p.email_public then u.email::text end` with a bare `u.email::text` — the mutation that publishes the address of every member who opted out — and confirm `nulls a hidden email for other members` fails. Restore, reset, confirm green.

A gate that refuses the wrong people and a projection that leaks the right people's data are different failures. Control both.

Restore the line, `npx supabase db reset`, re-run, confirm 9 pass, and confirm `git diff` shows the line back. **A security test that passes with the security removed manufactures confidence rather than providing it — if the control does not fire, the test is wrong, not the control.**

- [ ] **Step 7: Verify and commit**

Run: `npm test && npm run lint && npm run typecheck && npm run build`

```bash
git add supabase/migrations/0008_member_directory.sql tests/rls/directory.test.ts lib/supabase/types.ts
git commit -m "feat: add member directory schema, titles function and directory gate"
```

---

## Task 2: The club's vocabulary

**Files:**
- Create: `lib/club-titles.ts`, `tests/unit/club-titles.test.ts`

**Interfaces:**
- Produces: `BUREAU_ROLES` and `TITRES` as `readonly string[]`; `BureauRole` and `Titre` string-union types; `bureauRoleLabel(slug: string | null): string | null` and `titreLabel(slug: string | null): string | null`.

Every later task consumes this. It exists as its own module so the labels have exactly one definition — the alternative is the same French strings copied into the profile page, the directory, and the admin table, drifting apart.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/club-titles.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  BUREAU_ROLES,
  TITRES,
  bureauRoleLabel,
  titreLabel,
} from '@/lib/club-titles'

describe('club titles', () => {
  it('labels every slug it declares', () => {
    for (const slug of BUREAU_ROLES) expect(bureauRoleLabel(slug)).toBeTruthy()
    for (const slug of TITRES) expect(titreLabel(slug)).toBeTruthy()
  })

  it('returns null for no title rather than an empty label', () => {
    expect(bureauRoleLabel(null)).toBeNull()
    expect(titreLabel(null)).toBeNull()
  })

  it('returns null for an unknown slug instead of rendering the slug', () => {
    expect(bureauRoleLabel('grand-manitou')).toBeNull()
    expect(titreLabel('grand-manitou')).toBeNull()
  })

  // The tradition titles are invariable: a woman who wins the tir is
  // empereur, and direction.mdx lists women as Censeur, Roy and
  // Connétable. The bureau titles do inflect — the same page writes
  // "Secrétaire générale" for one holder and "Trésorier général" for
  // another — and one label serves whoever holds the office, so those
  // carry the inclusive form.
  it('keeps the tradition titles uninflected', () => {
    for (const slug of TITRES) {
      expect(titreLabel(slug)).not.toContain('·')
    }
  })

  it('gives the inflected bureau titles their inclusive form', () => {
    expect(bureauRoleLabel('secretaire_general')).toContain('·')
    expect(bureauRoleLabel('tresorier_general')).toContain('·')
  })
})
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `npm test -- tests/unit/club-titles.test.ts`
Expected: FAIL — cannot resolve `@/lib/club-titles`.

- [ ] **Step 3: Write the module**

`lib/club-titles.ts`:

```ts
/**
 * The club's own vocabulary, taken from
 * content/pages/la-compagnie/direction.mdx. Nothing here is invented, and
 * nothing here has been confirmed by the club either — the page it came
 * from was written while the old site was returning 503s. It is on the
 * verification list in docs/HANDOFF.md.
 *
 * These slugs are also a CHECK constraint in 0008_member_directory.sql.
 * Adding one means a migration; they must stay in step.
 */

export const BUREAU_ROLES = [
  'capitaine',
  'lieutenant',
  'secretaire_general',
  'secretaire_adjoint',
  'tresorier_general',
  'tresorier_adjoint',
  'commission_travaux',
] as const

export const TITRES = [
  'censeur',
  'officier_de_tir',
  'porte_drapeau',
  'porte_drapeau_adjoint',
  'connetable',
  'empereur',
  'roy',
  'roitelet',
] as const

export type BureauRole = (typeof BUREAU_ROLES)[number]
export type Titre = (typeof TITRES)[number]

/**
 * Offices, and they inflect — direction.mdx writes "Secrétaire générale"
 * for one holder and "Trésorier général" for another. One label has to
 * serve whoever holds the office and this cycle stores nobody's gender,
 * so the labels take the inclusive form.
 */
const BUREAU_LABELS: Record<BureauRole, string> = {
  capitaine: 'Capitaine / Président·e',
  lieutenant: 'Lieutenant·e / Vice-président·e',
  secretaire_general: 'Secrétaire général·e',
  secretaire_adjoint: 'Secrétaire adjoint·e',
  tresorier_general: 'Trésorier·ère général·e',
  tresorier_adjoint: 'Trésorier·ère adjoint·e',
  commission_travaux: 'Commission travaux',
}

/**
 * The chevalerie tradition, and these are invariable. A woman who wins the
 * tir is empereur, not empereuse — the title belongs to the tradition
 * rather than to its holder, and direction.mdx bears that out: Censeur :
 * Anne Buclin, Roy : Annie Folliet, Connétable : Paulette Bonnardot.
 * Adding inclusive forms here would be a correction the club has not made.
 */
const TITRE_LABELS: Record<Titre, string> = {
  censeur: 'Censeur',
  officier_de_tir: 'Officier de tir',
  porte_drapeau: 'Porte-drapeau',
  porte_drapeau_adjoint: 'Porte-drapeau adjoint',
  connetable: 'Connétable',
  empereur: 'Empereur',
  roy: 'Roy',
  roitelet: 'Roitelet',
}

/**
 * null for "holds no such title" and null for "unknown slug" alike. An
 * unknown slug must never be rendered raw: the database CHECK should make
 * it impossible, and if one ever appears the page should show nothing
 * rather than print `grand-manitou` at a club member.
 */
export function bureauRoleLabel(slug: string | null): string | null {
  if (slug === null) return null
  return BUREAU_LABELS[slug as BureauRole] ?? null
}

export function titreLabel(slug: string | null): string | null {
  if (slug === null) return null
  return TITRE_LABELS[slug as Titre] ?? null
}
```

- [ ] **Step 4: Run it and confirm it passes**

Run: `npm test -- tests/unit/club-titles.test.ts`
Expected: PASS — 5 tests. Total unit/RLS becomes **169**.

- [ ] **Step 5: Commit**

```bash
git add lib/club-titles.ts tests/unit/club-titles.test.ts
git commit -m "feat: add the club's title vocabulary as one module"
```

---

## Task 3: The members' area and the directory

**Files:**
- Create: `lib/directory.ts`, `app/(public)/espace-membres/layout.tsx`, `app/(public)/espace-membres/page.tsx`, `app/(public)/espace-membres/annuaire/page.tsx`, `app/(public)/espace-membres/annuaire/[id]/page.tsx`
- Modify: `tests/e2e/fixtures.ts`
- Test: `tests/e2e/members-area.spec.ts` (created here, extended in Tasks 4 and 5)

**Interfaces:**
- Consumes: `createServerClient()` from `lib/supabase/server`; `bureauRoleLabel`, `titreLabel` from `lib/club-titles`; `list_directory` from Task 1.
- Produces: from `lib/directory.ts` — `type DirectoryEntry = { id: string; displayName: string; bureauRole: string | null; titre: string | null; email: string | null; phone: string | null }` and `listDirectory(): Promise<{ entries: DirectoryEntry[]; unavailable: boolean }>`. From `tests/e2e/fixtures.ts` — `createApprovedMember(email: string, password: string, displayName: string): Promise<string>`.

- [ ] **Step 1: Add the e2e fixture**

In `tests/e2e/fixtures.ts`, alongside the existing `createPublisher`:

```ts
/**
 * An approved member with the default 'member' role — not a publisher.
 * Returns the auth user id; delete it with deletePublisher(), which does
 * not care about the role.
 */
export async function createApprovedMember(
  email: string,
  password: string,
  displayName: string,
): Promise<string> {
  assertLocalSupabase()
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (error || !data.user) throw error ?? new Error('création du membre de test impossible')

  const { error: profileError } = await admin
    .from('profiles')
    .update({
      status: 'approved',
      approved_at: new Date().toISOString(),
      display_name: displayName,
    })
    .eq('id', data.user.id)
  if (profileError) throw profileError

  return data.user.id
}
```

`admin` and `assertLocalSupabase` already exist at module scope in that file — use them, do not create a second privileged client. `deletePublisher(id)` deletes any auth user regardless of role, so it is the teardown for these too.

- [ ] **Step 2: Write the failing e2e**

Create `tests/e2e/members-area.spec.ts`:

```ts
import { test, expect } from '@playwright/test'
import { createApprovedMember, createPublisher, deletePublisher } from './fixtures'

const PASSWORD = 'motdepasse-de-test-42'
const READER_EMAIL = `annuaire-lecteur-${Date.now()}@example.test`
const SUBJECT_EMAIL = `annuaire-sujet-${Date.now()}@example.test`

let readerId: string
let subjectId: string

test.beforeAll(async () => {
  readerId = await createApprovedMember(READER_EMAIL, PASSWORD, 'Lecteur Annuaire')
  subjectId = await createApprovedMember(SUBJECT_EMAIL, PASSWORD, 'Sujet Annuaire')
})

test.afterAll(async () => {
  await deletePublisher(readerId)
  await deletePublisher(subjectId)
})

async function signIn(page: import('@playwright/test').Page, email: string) {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()

  // Wait for the redirect before anything navigates away. click() resolves
  // when the event dispatches, not when the server action's redirect and
  // its Set-Cookie have landed, so a page.goto() straight after this races
  // the session cookie and fails intermittently.
  //
  // signIn() (app/(public)/connexion/actions.ts) always redirects to
  // /admin/articles regardless of role. A plain member is not a publisher,
  // so they land on the admin gate's "Accès réservé" screen rather than any
  // admin content — the URL is the signal that the redirect completed, not
  // a claim about what they can see. tests/e2e/auth.spec.ts uses the same
  // pattern.
  await expect(page).toHaveURL(/\/admin\/articles/)
}

test('an approved member reaches the directory and sees another member', async ({ page }) => {
  await signIn(page, READER_EMAIL)

  await page.goto('/espace-membres/annuaire')
  await expect(page.getByRole('link', { name: /Sujet Annuaire/ })).toBeVisible()

  await page.getByRole('link', { name: /Sujet Annuaire/ }).click()
  await expect(page.getByRole('heading', { name: 'Sujet Annuaire' })).toBeVisible()
  await expect(page.getByText(SUBJECT_EMAIL)).toBeVisible()
})

test('a signed-out visitor cannot reach the members area', async ({ page }) => {
  await page.goto('/espace-membres/annuaire')
  await expect(page).toHaveURL(/\/connexion/)
})
```

- [ ] **Step 3: Run and confirm it fails**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/members-area.spec.ts --workers=1`
Expected: FAIL — `/espace-membres/annuaire` 404s.

- [ ] **Step 4: Implement `lib/directory.ts`**

```ts
import { createServerClient } from '@/lib/supabase/server'

export type DirectoryEntry = {
  id: string
  displayName: string
  bureauRole: string | null
  titre: string | null
  email: string | null
  phone: string | null
}

/**
 * The whole directory, as the signed-in member is allowed to see it.
 *
 * There is no filtering here and there must never be any: list_directory()
 * nulls hidden fields in its own projection, so a hidden phone number is
 * absent from the payload rather than dropped before rendering. A privacy
 * decision made in application code is not made at all — a server action
 * is reachable without any page render.
 *
 * The caller's own session is used, never the service role. The function
 * checks is_approved_member() internally, so a pending or suspended caller
 * gets an empty list rather than an error.
 */
export async function listDirectory(): Promise<{
  entries: DirectoryEntry[]
  unavailable: boolean
}> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('list_directory')

  if (error) {
    console.error('listDirectory failed:', error)
    // An outage must not look like a club with no members.
    return { entries: [], unavailable: true }
  }

  const entries = (data ?? []).map((row) => ({
    id: row.id,
    displayName: row.display_name,
    bureauRole: row.bureau_role,
    titre: row.titre,
    email: row.email,
    phone: row.phone,
  }))

  return { entries, unavailable: false }
}
```

- [ ] **Step 5: Implement the gate**

`app/(public)/espace-membres/layout.tsx`:

```tsx
import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'

export const metadata = { title: 'Espace membres', robots: { index: false } }

/**
 * Turns a stranger away with something readable instead of a broken page.
 *
 * This is NOT the data barrier, and nothing below it may rely on it as
 * one. Next renders a page in parallel with its layout, so an early return
 * here hides pixels, not data — cycle 1 proved exactly that, with a
 * sabotaged build in which a pending member's response body carried every
 * member's email while the screen showed only a refusal. The real gate is
 * inside list_directory().
 */
export default async function MembersLayout({ children }: { children: ReactNode }) {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/connexion')

  // Delegated to the database rather than re-derived from status here:
  // is_approved_member() is the single definition, and this must not drift
  // from it. An RPC error yields no data, which denies — fails closed.
  const { data: isMember } = await supabase.rpc('is_approved_member')

  if (!isMember) {
    return (
      <div className="mx-auto max-w-sm py-16 text-center">
        <h1 className="mb-4 text-3xl">Accès réservé</h1>
        <p className="text-secondaire">
          Cet espace est réservé aux membres de la compagnie dont le compte a
          été validé.
        </p>
      </div>
    )
  }

  return <>{children}</>
}
```

- [ ] **Step 6: Implement the landing**

`app/(public)/espace-membres/page.tsx`:

```tsx
import Link from 'next/link'

export default function MembersHomePage() {
  return (
    <div className="mx-auto max-w-2xl py-8">
      <h1 className="mb-8 text-3xl">Espace membres</h1>

      <ul className="flex flex-col gap-4">
        <li>
          <Link
            href="/espace-membres/annuaire"
            className="block rounded-sm border border-foret/20 p-5 hover:border-laiton"
          >
            <span className="label-caps block text-foret">Annuaire</span>
            <span className="mt-1 block text-sm text-secondaire">
              Les membres de la compagnie et leurs coordonnées partagées.
            </span>
          </Link>
        </li>
        <li>
          <Link
            href="/espace-membres/profil"
            className="block rounded-sm border border-foret/20 p-5 hover:border-laiton"
          >
            <span className="label-caps block text-foret">Mon profil</span>
            <span className="mt-1 block text-sm text-secondaire">
              Vos coordonnées et ce que les autres membres peuvent en voir.
            </span>
          </Link>
        </li>
      </ul>
    </div>
  )
}
```

Two links is the whole page, deliberately. No placeholder cards for the calendar or carpooling: they do not exist, and a page advertising them would be lying to a member.

- [ ] **Step 7: Implement the directory list**

`app/(public)/espace-membres/annuaire/page.tsx`:

```tsx
import Link from 'next/link'
import { listDirectory } from '@/lib/directory'
import { bureauRoleLabel, titreLabel } from '@/lib/club-titles'

export default async function DirectoryPage() {
  const { entries, unavailable } = await listDirectory()

  if (unavailable) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <h1 className="mb-8 text-3xl">Annuaire</h1>
        <p role="alert" className="text-alerte">
          L&apos;annuaire est temporairement indisponible.
        </p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl py-8">
      <h1 className="mb-8 text-3xl">Annuaire</h1>

      <ul className="divide-y divide-foret/10">
        {entries.map((entry) => {
          const roles = [bureauRoleLabel(entry.bureauRole), titreLabel(entry.titre)]
            .filter(Boolean)
            .join(' · ')

          return (
            <li key={entry.id}>
              <Link
                href={`/espace-membres/annuaire/${entry.id}`}
                className="block py-3 hover:text-sauge"
              >
                <span className="font-serif text-lg text-foret">{entry.displayName}</span>
                {roles && <span className="ml-3 text-sm text-secondaire">{roles}</span>}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
```

- [ ] **Step 8: Implement the detail page**

`app/(public)/espace-membres/annuaire/[id]/page.tsx`:

```tsx
import { notFound } from 'next/navigation'
import { listDirectory } from '@/lib/directory'
import { bureauRoleLabel, titreLabel } from '@/lib/club-titles'

/**
 * Reads the same function as the list rather than a second one: one gate,
 * one thing to test, and no way for the two to drift. An id that is not an
 * approved member simply is not in the result, so the page 404s instead of
 * reporting that someone is suspended.
 */
export default async function MemberPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const { entries, unavailable } = await listDirectory()

  if (unavailable) {
    return (
      <p role="alert" className="mx-auto max-w-2xl py-8 text-alerte">
        L&apos;annuaire est temporairement indisponible.
      </p>
    )
  }

  const member = entries.find((entry) => entry.id === id)
  if (!member) notFound()

  const roles = [bureauRoleLabel(member.bureauRole), titreLabel(member.titre)].filter(Boolean)

  return (
    <div className="mx-auto max-w-2xl py-8">
      <h1 className="mb-2 text-3xl">{member.displayName}</h1>

      {roles.length > 0 && (
        <p className="label-caps mb-8 text-foret">{roles.join(' · ')}</p>
      )}

      <dl className="flex flex-col gap-3 text-sm">
        {member.email && (
          <div>
            <dt className="label-caps text-foret">E-mail</dt>
            <dd>
              <a href={`mailto:${member.email}`} className="text-secondaire hover:text-sauge">
                {member.email}
              </a>
            </dd>
          </div>
        )}
        {member.phone && (
          <div>
            <dt className="label-caps text-foret">Téléphone</dt>
            <dd className="text-secondaire">{member.phone}</dd>
          </div>
        )}
        {!member.email && !member.phone && (
          <p className="text-secondaire">
            Ce membre n&apos;a pas partagé de coordonnées.
          </p>
        )}
      </dl>
    </div>
  )
}
```

- [ ] **Step 9: Run the tests and confirm they pass**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/members-area.spec.ts --workers=1`
Expected: PASS — 2 tests.

- [ ] **Step 10: Verify and commit**

Run: `npm test && npm run lint && npm run typecheck && npm run build`

```bash
git add lib/directory.ts app/\(public\)/espace-membres tests/e2e/members-area.spec.ts tests/e2e/fixtures.ts
git commit -m "feat: add the members area and the directory"
```

---

## Task 4: The member's own profile

**Files:**
- Create: `app/(public)/espace-membres/profil/page.tsx`, `app/(public)/espace-membres/profil/actions.ts`
- Modify: `tests/e2e/members-area.spec.ts`

**Interfaces:**
- Consumes: `createServerClient()`; `bureauRoleLabel`, `titreLabel`; `list_directory` indirectly, via the e2e assertion.
- Produces: `updateProfile(formData: FormData): Promise<{ error: string } | { saved: true }>`.

- [ ] **Step 1: Write the failing e2e**

Append to `tests/e2e/members-area.spec.ts`:

```ts
test('a member can share a phone number and another member then sees it', async ({ page }) => {
  await signIn(page, SUBJECT_EMAIL)

  await page.goto('/espace-membres/profil')
  // { exact: true } — Playwright's default is case-insensitive substring
  // matching, so a bare 'Téléphone' also matches the checkbox labelled
  // "Afficher mon téléphone aux membres de la compagnie" and trips
  // strict mode. The copy is a consent decision and stays as it is; the
  // locator is what gets narrowed.
  await page.getByLabel('Téléphone', { exact: true }).fill('0102030405')
  await page.getByLabel(/Afficher mon téléphone/).check()
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('status')).toContainText(/enregistr/i)

  // The point of the test: visible to *another* member, from the database,
  // not merely echoed back on the form that set it.
  await page.context().clearCookies()
  await signIn(page, READER_EMAIL)
  await page.goto(`/espace-membres/annuaire/${subjectId}`)
  await expect(page.getByText('0102030405')).toBeVisible()
})

test('a hidden phone number is absent from the response body, not just the page', async ({
  page,
}) => {
  await signIn(page, SUBJECT_EMAIL)
  await page.goto('/espace-membres/profil')
  await page.getByLabel('Téléphone', { exact: true }).fill('0605040302')
  await page.getByLabel(/Afficher mon téléphone/).uncheck()
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('status')).toContainText(/enregistr/i)

  await page.context().clearCookies()
  await signIn(page, READER_EMAIL)

  // Asserted against the raw body, not the DOM. Cycle 1 proved data can
  // sit in the flight payload while the screen shows nothing, so a
  // getByText assertion cannot see this class of leak.
  const response = await page.request.get(`/espace-membres/annuaire/${subjectId}`)
  expect(await response.text()).not.toContain('0605040302')
})
```

- [ ] **Step 2: Run and confirm it fails**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/members-area.spec.ts --workers=1`
Expected: FAIL — `/espace-membres/profil` 404s.

- [ ] **Step 3: Implement the action**

`app/(public)/espace-membres/profil/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'

export async function updateProfile(formData: FormData) {
  const supabase = await createServerClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée. Reconnectez-vous.' }

  const displayName = String(formData.get('displayName') ?? '').trim()
  if (!displayName) return { error: 'Le nom est obligatoire.' }

  const phoneRaw = String(formData.get('phone') ?? '').trim()

  // The column list is a hardcoded literal: no client input can influence
  // which columns are written. The row policy from 0004 confines the
  // update to the caller's own row, and status, role, bureau_role and
  // titre are not granted to `authenticated` at all.
  const { error } = await supabase
    .from('profiles')
    .update({
      display_name: displayName,
      phone: phoneRaw === '' ? null : phoneRaw,
      phone_public: formData.get('phonePublic') === 'on',
      email_public: formData.get('emailPublic') === 'on',
    })
    .eq('id', user.id)

  if (error) {
    console.error('updateProfile failed:', error)
    return { error: "L'enregistrement a échoué. Réessayez." }
  }

  revalidatePath('/espace-membres/profil')
  revalidatePath('/espace-membres/annuaire')
  return { saved: true as const }
}
```

- [ ] **Step 4: Implement the page**

`app/(public)/espace-membres/profil/page.tsx` — a server component that reads the profile, then renders a small client form. Put the form in the same file as a named client component only if that is the established pattern in this repo; otherwise follow whatever `app/(public)/connexion/page.tsx` does.

```tsx
import { createServerClient } from '@/lib/supabase/server'
import { bureauRoleLabel, titreLabel } from '@/lib/club-titles'
import { ProfileForm } from './ProfileForm'

export default async function ProfilePage() {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // The layout has already turned away anyone without a session; this is
  // for the type, not for the gate.
  if (!user) return null

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, phone, phone_public, email_public, bureau_role, titre')
    .eq('id', user.id)
    .maybeSingle()

  // A Google-only account has no password identity, so offering a password
  // change would be a button that cannot work.
  const hasPassword = (user.identities ?? []).some((i) => i.provider === 'email')

  return (
    <div className="mx-auto max-w-lg py-8">
      <h1 className="mb-8 text-3xl">Mon profil</h1>

      <ProfileForm
        displayName={profile?.display_name ?? ''}
        phone={profile?.phone ?? ''}
        phonePublic={profile?.phone_public ?? false}
        emailPublic={profile?.email_public ?? true}
      />

      <dl className="mt-10 flex flex-col gap-4 border-t border-foret/15 pt-8 text-sm">
        <div>
          <dt className="label-caps text-foret">Adresse e-mail</dt>
          <dd className="text-secondaire">{user.email}</dd>
          <dd className="mt-1 text-xs text-secondaire">
            Pour changer d&apos;adresse, contactez un administrateur de la
            compagnie.
          </dd>
        </div>

        <div>
          <dt className="label-caps text-foret">Fonction au bureau</dt>
          <dd className="text-secondaire">
            {bureauRoleLabel(profile?.bureau_role ?? null) ?? 'Aucune'}
          </dd>
        </div>

        <div>
          <dt className="label-caps text-foret">Titre</dt>
          <dd className="text-secondaire">
            {titreLabel(profile?.titre ?? null) ?? 'Aucun'}
          </dd>
        </div>

        <div>
          <dt className="label-caps text-foret">Mot de passe</dt>
          <dd className="text-secondaire">
            {hasPassword ? (
              <a href="/mot-de-passe/reinitialisation" className="hover:text-sauge">
                Changer mon mot de passe
              </a>
            ) : (
              'Vous vous connectez avec Google.'
            )}
          </dd>
        </div>
      </dl>
    </div>
  )
}
```

`app/(public)/espace-membres/profil/ProfileForm.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { updateProfile } from './actions'

const initialState: { error?: string; saved?: true } = {}

export function ProfileForm({
  displayName,
  phone,
  phonePublic,
  emailPublic,
}: {
  displayName: string
  phone: string
  phonePublic: boolean
  emailPublic: boolean
}) {
  const [state, formAction, pending] = useActionState(
    async (_prev: typeof initialState, formData: FormData) =>
      (await updateProfile(formData)) ?? {},
    initialState,
  )

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Nom affiché</span>
        <input
          name="displayName"
          defaultValue={displayName}
          required
          className="rounded-sm border border-foret/25 px-3 py-2"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Téléphone</span>
        <input
          name="phone"
          type="tel"
          defaultValue={phone}
          autoComplete="tel"
          className="rounded-sm border border-foret/25 px-3 py-2"
        />
      </label>

      {/*
        The audience is named in the label. "Visible" on its own reads as
        "visible on the internet", and on that reading a member would be
        consenting to publish their phone number to the world.
      */}
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="emailPublic" defaultChecked={emailPublic} className="mt-1" />
        <span>Afficher mon e-mail aux membres de la compagnie</span>
      </label>

      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="phonePublic" defaultChecked={phonePublic} className="mt-1" />
        <span>Afficher mon téléphone aux membres de la compagnie</span>
      </label>

      <p className="text-xs text-secondaire">
        Ces informations ne sont jamais visibles par les visiteurs du site.
        Seuls les membres dont le compte a été validé y ont accès.
      </p>

      {state.error && (
        <p role="alert" className="text-sm text-alerte">
          {state.error}
        </p>
      )}
      {state.saved && (
        <p role="status" className="text-sm text-sauge">
          Vos informations ont été enregistrées.
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="label-caps self-start rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60"
      >
        {pending ? 'Enregistrement…' : 'Enregistrer'}
      </button>
    </form>
  )
}
```

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/members-area.spec.ts --workers=1`
Expected: PASS — 4 tests.

- [ ] **Step 6: Verify and commit**

Run: `npm test && npm run lint && npm run typecheck && npm run build`

```bash
git add app/\(public\)/espace-membres/profil tests/e2e/members-area.spec.ts
git commit -m "feat: add the member profile with per-field visibility"
```

---

## Task 5: Auth-aware navigation

**Files:**
- Create: `components/layout/AccountControl.tsx`
- Modify: `components/layout/SiteNav.tsx`, `components/layout/MobileMenu.tsx`, `tests/e2e/members-area.spec.ts`

**Interfaces:**
- Consumes: `createBrowserClient()` from `lib/supabase/client`; `signOut` from `app/(public)/connexion/actions`.
- Produces: `<AccountControl />` — no props.

**The navigation is never a security boundary.** It is a convenience, and `/espace-membres` and `/admin` enforce access themselves regardless of what it shows. Nothing here may be relied on to protect anything.

- [ ] **Step 1: Write the failing e2e**

Append to `tests/e2e/members-area.spec.ts`:

```ts
test('the header offers the members area once signed in, and admin only to publishers', async ({
  page,
}) => {
  await page.goto('/')
  // Server-rendered, so it is correct before hydration, for crawlers, and
  // with JavaScript disabled.
  await expect(page.getByRole('link', { name: 'Connexion' })).toBeVisible()

  await signIn(page, READER_EMAIL)
  await page.goto('/')

  await expect(page.getByRole('link', { name: 'Espace membres' })).toBeVisible()

  await page.getByRole('button', { name: /Lecteur Annuaire/ }).click()
  await expect(page.getByRole('link', { name: 'Mon profil' })).toBeVisible()
  // A plain member is not a publisher.
  await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0)
})

test('a publisher sees the administration link', async ({ page }) => {
  const email = `annuaire-auteur-${Date.now()}@example.test`
  const id = await createPublisher(email, PASSWORD)
  try {
    await signIn(page, email)
    await page.goto('/')
    // createPublisher passes user_metadata.display_name = 'Testeur', which
    // handle_new_user() copies onto the profile, so that is the account
    // control's button name for this fixture.
    await page.getByRole('button', { name: 'Testeur' }).click()
    await expect(page.getByRole('link', { name: 'Administration' })).toBeVisible()
  } finally {
    await deletePublisher(id)
  }
})
```

- [ ] **Step 2: Run and confirm it fails**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/members-area.spec.ts --workers=1`
Expected: FAIL — no `Espace membres` link exists.

- [ ] **Step 3: Implement the account control**

`components/layout/AccountControl.tsx`:

```tsx
'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createBrowserClient } from '@/lib/supabase/client'
import { signOut } from '@/app/(public)/connexion/actions'

type Account = { displayName: string; isPublisher: boolean }

/**
 * Upgrades the header's Connexion link to the signed-in state, in the
 * browser.
 *
 * Why not on the server: SiteHeader renders on every public page, and
 * reading the session there would make all of them dynamic — the MDX
 * content pages are statically prerendered today and would start
 * recompiling on every request. So the server always renders Connexion,
 * which is correct for signed-out visitors, for crawlers and with
 * JavaScript off, and this swaps it once the session is known.
 *
 * None of this is an authorisation check. /espace-membres and /admin
 * enforce access themselves; the worst case here is a member seeing
 * Connexion for a moment, or one wasted click.
 */
export function AccountControl() {
  const [account, setAccount] = useState<Account | null>(null)
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    const supabase = createBrowserClient()

    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user || cancelled) return

      const [{ data: profile }, { data: isPublisher }] = await Promise.all([
        supabase.from('profiles').select('display_name').eq('id', user.id).maybeSingle(),
        supabase.rpc('is_publisher'),
      ])

      if (!cancelled) {
        setAccount({
          displayName: profile?.display_name ?? 'Mon compte',
          isPublisher: Boolean(isPublisher),
        })
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [])

  // Escape closes and returns focus to the control that opened the menu;
  // a click outside closes it. Same behaviour as MobileMenu — this is a
  // click-activated menu, never a hover dropdown.
  useEffect(() => {
    if (!open) return

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      setOpen(false)
    }

    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onPointerDown)
    }
  }, [open])

  // Signed out, and the pre-hydration state. min-w keeps the nav from
  // jumping when the swap lands.
  if (!account) {
    return (
      <span className="inline-flex min-w-[9rem] justify-end">
        <Link href="/connexion" className="label-caps text-foret hover:text-sauge">
          Connexion
        </Link>
      </span>
    )
  }

  return (
    <span className="relative inline-flex min-w-[9rem] justify-end gap-6">
      <Link href="/espace-membres" className="label-caps text-foret hover:text-sauge">
        Espace membres
      </Link>

      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        className="label-caps text-foret hover:text-sauge"
      >
        {account.displayName}
      </button>

      {open && (
        <div
          ref={menuRef}
          className="absolute right-0 top-full z-10 mt-2 flex w-56 flex-col gap-2 rounded-sm border border-foret/20 bg-parchemin p-4 text-sm"
        >
          <Link href="/espace-membres/profil" className="text-secondaire hover:text-sauge">
            Mon profil
          </Link>
          {account.isPublisher && (
            <Link href="/admin/articles" className="text-secondaire hover:text-sauge">
              Administration
            </Link>
          )}
          <form action={signOut}>
            <button type="submit" className="text-secondaire hover:text-sauge">
              Déconnexion
            </button>
          </form>
        </div>
      )}
    </span>
  )
}
```

- [ ] **Step 4: Put it in both navigations**

In `components/layout/SiteNav.tsx`, render `<AccountControl />` after the `NAV_ITEMS` list, inside the same `<ul>` as a final `<li>` or immediately after the `</ul>` — whichever keeps the existing flex alignment. Import it at the top.

In `components/layout/MobileMenu.tsx`, render it at the end of the menu's link list so the same three destinations are reachable on a phone. Its focusable elements are picked up automatically by that component's existing `getFocusable()` query, which selects `a[href], button:not([disabled])`.

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/members-area.spec.ts --workers=1`
Expected: PASS — 6 tests.

- [ ] **Step 6: Confirm the public pages are still statically prerendered**

Run: `npm run build`

Expected: the route table still shows `●` or `○` for the MDX content routes and `○` for `/connexion`, `/contacts`, `/inscription`. **If any of them became `ƒ`, the auth read has leaked onto the server — stop and report it.** That is the entire reason this component exists.

- [ ] **Step 7: Verify and commit**

Run: `npm test && npm run lint && npm run typecheck && npm run build`

```bash
git add components/layout tests/e2e/members-area.spec.ts
git commit -m "feat: offer the members area and admin from the header once signed in"
```

---

## Task 6: Titles on the member management screen

**Files:**
- Modify: `lib/members.ts`, `app/admin/membres/actions.ts`, `components/admin/MemberTable.tsx`, `tests/e2e/member-admin.spec.ts`

**Interfaces:**
- Consumes: `set_member_titles(target uuid, new_bureau_role text, new_titre text)` from Task 1; `BUREAU_ROLES`, `TITRES`, `bureauRoleLabel`, `titreLabel` from Task 2.
- Produces: `setTitles(id: string, bureauRole: string | null, titre: string | null): Promise<{ error: string } | void>`; `MemberRow` gains `bureauRole: string | null` and `titre: string | null`.

- [ ] **Step 1: Write the failing e2e**

Append to `tests/e2e/member-admin.spec.ts`, inside the existing `as the club admin` describe block:

```ts
test('an admin can award a title and it reaches the database', async ({ page }) => {
  const name = 'Titre Test'
  const id = await mk(`mgmt-titre-${Date.now()}@example.test`, 'approved', 'member', name)

  await page.goto('/admin/membres')
  const row = page.getByRole('row').filter({ hasText: name })
  await row.getByLabel(new RegExp(`Titre de ${name}`)).selectOption('roy')

  // Not `toContainText('Roy')`: the <select>'s own option list always
  // contains that text whether or not it is selected, so that assertion is
  // true before the server action has done anything. It never waits for the
  // write, and the database read below then races ahead and sees a stale
  // null. "actuellement Roy" only appears once set_member_titles has
  // committed and revalidatePath has re-rendered the row.
  await expect(row).toContainText('actuellement Roy')

  const { data } = await admin.from('profiles').select('titre').eq('id', id).single()
  expect(data?.titre).toBe('roy')
})
```

- [ ] **Step 2: Run and confirm it fails**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/member-admin.spec.ts --workers=1`
Expected: FAIL — no such select exists.

- [ ] **Step 3: Carry the columns through `lib/members.ts`**

Add `bureauRole: string | null` and `titre: string | null` to `MemberRow`. Add `bureau_role, titre` to the `select(...)` in `listMembers`, and map them in the row construction alongside the existing fields.

- [ ] **Step 4: Add the action**

In `app/admin/membres/actions.ts`, beside the existing `setRole`:

```ts
export async function setTitles(id: string, bureauRole: string | null, titre: string | null) {
  return call('set_member_titles', {
    target: id,
    new_bureau_role: bureauRole,
    new_titre: titre,
  })
}
```

`call()` already surfaces the database's French refusals for the known SQLSTATEs and collapses everything else into the generic message. `set_member_titles` raises `check_violation` for an unknown value, which is one of those codes, so "Titre inconnu : …" reaches the screen unchanged.

- [ ] **Step 5: Add the two selects**

In `components/admin/MemberTable.tsx`, add two `<th>` cells (`Fonction`, `Titre`) and two `<td>` cells per row, each a `<select>` following the existing role select exactly: `aria-label={`Fonction de ${member.displayName}`}` and `aria-label={`Titre de ${member.displayName}`}`, `defaultValue={member.bureauRole ?? ''}`, `disabled={isPending}`, and an `onChange` calling the shared `run(...)` helper.

Each select is followed by an `actuellement …` line showing the value currently in the database, mirroring the one the role select already has — it is what makes a failed change visible, and what a test can assert on without matching the select's own option text. Render `aucune` / `aucun` when the field is null.

Each carries an empty first option labelled `Aucune` / `Aucun`, whose value `''` must be converted to `null` before the action is called — the database takes `NULL` to mean "no title", and sending the empty string would fail the CHECK constraint. Options come from `BUREAU_ROLES` and `TITRES`, labelled with `bureauRoleLabel` and `titreLabel`.

Changing either select sends **both** current values, since `set_member_titles` writes both columns in one statement: read the other select's value from the row's data rather than assuming it is unchanged.

- [ ] **Step 6: Run the tests and confirm they pass**

Run: `npx supabase db reset && npm run test:e2e -- tests/e2e/member-admin.spec.ts --workers=1`
Expected: PASS — 9 tests.

- [ ] **Step 7: Full verification and commit**

Run: `npm test && npm run lint && npm run typecheck && npm run build`, then `npx supabase db reset && npm run test:e2e -- --workers=1`.

Expected totals: **169 unit/RLS, 64 e2e.**

```bash
git add lib/members.ts app/admin/membres/actions.ts components/admin/MemberTable.tsx tests/e2e/member-admin.spec.ts
git commit -m "feat: set bureau roles and tradition titles from the admin"
```

---

## Self-Review

**Spec coverage.**

| Spec section | Task |
|---|---|
| §3 Routes and the layout gate | 3 |
| §3 The header, click-activated menu, browser-side swap | 5 |
| §4 Columns, defaults, vocabulary, grants | 1, 2 |
| §4 `set_member_titles` and the inverse NULL trap | 1 (function + test), 6 (UI) |
| §5 `list_directory`, execute grants, one gate for list and detail | 1, 3 |
| §6 Profile, toggle copy, password/Google case | 4 |
| §7 Email displayed, not editable | 4 |
| §8 Unavailable, 404, suspended | 3 |
| §9 Database tests 1–7 and the negative control | 1 |
| §9 End-to-end | 3, 4, 5 |
| §10 One migration, no human-only steps | 1 |

**Type consistency.** `DirectoryEntry` is produced in Task 3 and consumed only there. `MemberRow`'s two new fields are named `bureauRole`/`titre` in TypeScript and `bureau_role`/`titre` in SQL throughout. `bureauRoleLabel`/`titreLabel` keep the same names in Tasks 2, 3, 4 and 6. `setTitles` (the action) is distinct from `set_member_titles` (the RPC) deliberately, matching the existing `setRole`/`set_member_role` pair.

**One thing deliberately left to the implementer.** Task 5 step 4 does not dictate the exact JSX placement inside `SiteNav` and `MobileMenu`, because both files have existing flex and focus-management arrangements that must not be disturbed. The requirement — reachable on both, and picked up by `MobileMenu`'s existing `getFocusable()` — is stated instead.
