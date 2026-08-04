# Members' Area — Way In, Profile, Directory

**Date:** 2026-08-04
**Status:** Approved, ready for implementation planning
**Cycle:** 2 (see §11 for what follows)

---

## 1. Context

Cycle 1 built the account lifecycle: members can register, an admin approves them, and the database refuses everything to an account that has not been approved. What it did not build is anywhere for an approved member to go. There is no link into a members' area from the site, and no members' area to link to.

This cycle builds the way in, the landing, and the two things that make it worth entering: a member's own profile, and a directory of the other members.

**Language:** French throughout. This document is in English; all user-facing strings and route segments are French.

## 2. Scope

### In scope

- Auth-aware navigation: a `Connexion` link that becomes `Espace membres`, plus an account control carrying *Mon profil*, *Administration* (when the role allows) and *Déconnexion*
- `/espace-membres`, gated on approved membership
- The member's own profile: name, phone, per-field visibility, password change
- The members-only directory: list and detail
- The two title fields added to the existing `/admin/membres` screen

### Out of scope — later cycles, each its own spec

Calendar and events, tournament inscriptions, carpooling, members-only posts.

**These are not deferred arbitrarily.** Carpooling and tournament inscriptions both attach to *events* — a ride is "who drives to which event", an inscription is "who competes at which event". An events model is the substrate both need, so it comes first, and building carpooling before it would mean inventing a shadow notion of "event" and reconciling it later.

### Out of scope — deliberately not built

- **Member photographs.** A trombinoscope would mean upload, storage, moderation, and a club that photographs minors. That is a cycle of its own if it is ever wanted, not a field on a form.
- **Search or filtering in the directory.** For a club this size the alphabetical list *is* the feature. Add a filter when someone asks for one.
- **Self-service email change.** See §7.

## 3. The way in

### Routes

| Route | Purpose |
|---|---|
| `/espace-membres` | Landing: the member's name, links to the directory and their profile |
| `/espace-membres/annuaire` | The directory |
| `/espace-membres/annuaire/[id]` | One member |
| `/espace-membres/profil` | The member's own profile |

All four sit under a layout that gates on `is_approved_member()` and fails closed — an RPC error yields no data, which denies. The shape follows `app/admin/layout.tsx`.

**The layout is not the data barrier.** Task 7's review established this by attack: under a build with the data-layer check removed, a pending member's response body carried every member's email address while the screen rendered only "Accès réservé". Next renders a page in parallel with its layout, so a layout's early return hides pixels, not data. The real gate is inside `list_directory()` (§5). The layout exists so a stranger sees a clean refusal instead of a broken page.

### The header

Signed out, the nav ends with a plain `Connexion` link. Signed in, that slot reads `Espace membres`, and an account control showing the member's name opens to *Mon profil*, *Administration* — only when `is_publisher()` — and *Déconnexion*. The mobile menu mirrors this.

The account control **opens on click, not on hover**, and follows the keyboard behaviour `MobileMenu` already implements: Escape closes it and returns focus to the control that opened it, and a click outside closes it. This is the same decision made when section navigation was added — hover-activated dropdowns were rejected then and are rejected here, for the same reasons.

**The navigation is never a security boundary.** It is a convenience. `/espace-membres` and `/admin` enforce access themselves regardless of what the header shows, and nothing in the header may be relied on to protect anything.

### Why the swap happens in the browser

`SiteHeader` renders on every public page. Reading the session on the server would make every one of them dynamic, and the MDX content pages (`histoire`, `direction`, `tradition`…) are statically prerendered today — they would start recompiling MDX on every request.

So: **the server always renders `Connexion` as a real link**, which is correct for signed-out visitors, for crawlers, and with JavaScript disabled. A small client component upgrades it to `Espace membres` plus the account control once it reads the session. The slot reserves its width so the nav does not jump when the swap lands.

The cost is a brief moment in which a signed-in member sees `Connexion`. That is acceptable precisely because the nav is not a boundary: the worst case is one wasted click into a page that then does the real check.

Next 16's `cacheComponents` (Partial Prerendering) would remove this trade-off — a static shell with the auth-dependent part streamed in. It also flips data fetching to dynamic-by-default across the whole app and needs every page audited, so it is its own cycle, not a side quest in this one.

## 4. Data model

`profiles` gains five columns:

| Column | Type | Notes |
|---|---|---|
| `phone` | text | Nullable |
| `phone_public` | boolean | `not null default false` — opt-in |
| `email_public` | boolean | `not null default true` — opt-out |
| `bureau_role` | text | Nullable, checked against the list below |
| `titre` | text | Nullable, checked against the list below |

The two role columns are checked text, matching how `status` and `role` are already stored rather than introducing enums. They hold slugs; the French labels live in one TypeScript module.

### The defaults are a consent decision

Email is how the club already contacts its members and is the lower-stakes field, so it is visible to other approved members by default. **A phone number is not published unless the member turns it on.** Nobody's mobile number becomes visible because a migration ran.

### The club's vocabulary

Taken from `content/pages/la-compagnie/direction.mdx`. Nothing here is invented.

**Bureau:** capitaine/président, lieutenant/vice-président, secrétaire général·e, secrétaire adjoint·e, trésorier·ère général·e, trésorier·ère adjoint·e, commission travaux

**Titres:** censeur, officier de tir, porte-drapeau, porte-drapeau adjoint, connétable, empereur, roy, roitelet

Both are optional; most members hold neither. The bureau titles are offices; the titres are the chevalerie tradition, earned rather than appointed, which is why they are a separate field — a member can hold one, both, or neither, and real members do hold both.

### The two groups inflect differently, and that is not an oversight

**The tradition titles are invariable.** A woman who wins the tir is *empereur*, not *empereuse*; the title belongs to the tradition rather than to its holder. `direction.mdx` bears this out — *Censeur : Anne Buclin*, *Roy : Annie Folliet*, *Connétable : Paulette Bonnardot*. Rendering them with inclusive forms would be a correction the club has not made and does not want.

**The bureau titles do inflect** — the same page writes *Secrétaire générale* for one holder and *Trésorier général* for another. Because a fixed list has one label serving whoever holds the office, and this cycle deliberately stores nobody's gender, those labels take the inclusive form.

`direction.mdx` currently writes *Officier·ère de Tir*, which is inconsistent with the rule above. Reconcile it when the club confirms the vocabulary.

**These labels go on the club's verification list** (`docs/HANDOFF.md`). The page they came from was written when the old site was returning 503s and has never been confirmed.

**`direction.mdx` remains hand-written and stays the organigramme.** This cycle does not generate it from profile data, so the two can drift. That is accepted for now; the reason to store roles as slugs rather than free text is so the page *can* be generated from them later.

### Writes

The member's column grant extends to `phone`, `phone_public` and `email_public`, alongside the existing `display_name` and `signup_message`.

`bureau_role` and `titre` stay ungranted. They are set by `set_member_titles(target, bureau_role, titre)`, a `security definer` function checking `is_admin()` internally — for the same reason as every other administrative write in this project: **column grants are per-role, and `authenticated` covers members and admins alike**, so granting these columns would let any member award themselves a title.

It is called from the existing member management screen, `/admin/membres`, which already carries the approve, suspend, reinstate, role and delete actions. This cycle adds the two title fields to that screen; it does not build a second admin surface.

**A validation trap, stated because its mirror image already shipped once.** Here `NULL` is a legitimate value meaning "no title". Cycle 1's `set_member_role` had the opposite bug — `new_role not in (…)` evaluates to `NULL` for a `NULL` input, so the guard never fired and execution fell through. The guard here must reject unknown values *without* rejecting `NULL`, which is the inverse condition and just as easy to write backwards.

## 5. The directory's gate

```sql
create or replace function public.list_directory()
returns table (id uuid, display_name text, bureau_role text,
               titre text, email text, phone text) as $$
  select p.id, p.display_name, p.bureau_role, p.titre,
         case when p.email_public then u.email::text end,
         case when p.phone_public then p.phone end
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.status = 'approved'
    and public.is_approved_member()
  order by p.display_name;
$$ language sql stable security definer set search_path = public, pg_catalog;
```

Three properties, each deliberate:

**Hidden fields are `NULL` in the projection.** They are not filtered in the application and never reach the payload. A privacy decision made in application code is not made at all — a server action is reachable without any page render.

**`is_approved_member()` in the `WHERE` fails closed.** A pending or suspended caller gets zero rows.

**Execute is revoked from `public` and `anon`, granted to `authenticated`.** Functions are executable by everyone by default — the same class of default that produced cycle 1's open-signup privilege escalation.

### Why a function rather than a view

Email lives on `auth.users`. A function owned by `postgres` reads it directly, so **the directory never touches the service-role key** — one fewer place in the application holding a key that bypasses every policy. A view could not reach `auth.users` and would have brought the service role back into the read path.

It also keeps to the pattern five reviews have already validated here, rather than introducing a second mechanism whose gate is one clause in a view definition.

The detail page reads from this same function rather than a second one: one gate, one thing to test, no way for the two to drift.

The caller's own row is included, exactly as other members see it. That is deliberate: it is the only place a member can check what the club actually sees of them, which makes the visibility toggles verifiable rather than a claim.

## 6. Profile

**Editable by the member:** name, phone, and the two visibility toggles.

**Read-only:** email, fonction au bureau, titre.

The save action writes a hardcoded column list, so no client input can influence which columns are written.

### The toggle copy is part of the design

"Visible" will be read as "visible on the internet" unless the label says otherwise — and on that reading a member is consenting to publish their phone number to the world. The labels name the audience: **Visible par les membres de la compagnie**. Never "public".

### Password

Offered only to members who have one. A Google-only account has no password identity, and a change form for it cannot work — cycle 1's spec flagged this and nothing has covered it yet. Those members see *Vous vous connectez avec Google* instead.

## 7. Email is displayed, not editable

Changing an email means Supabase re-verifying the new address. Transactional email currently goes through Resend's sandbox sender, which only delivers to the account owner's address (`docs/HANDOFF.md`), so a member who edited their email today would be sent a confirmation they never receive — and would have stranded themselves on an address they cannot confirm.

The profile shows the address and says to ask an admin. The change flow belongs in a later cycle, once the club's domain is verified and it can be tested against reality. Shipping it now would repeat the exact shape of the two Criticals that got through the password reset: a feature that appears to work, cannot be verified locally, and whose failure is invisible to the person it fails.

An admin-set email change is also rejected for this cycle: it would let an admin silently point an account at their own address, with nothing recording that they did.

## 8. Error handling

**A failed directory read says so.** If `list_directory()` errors, the page renders an explicit message rather than an empty list. An outage must not look like a club with no members — the same failure `listMembers` had to fix one level down in cycle 1.

**An unknown or unapproved id 404s.** The function returns nothing for it, so the detail page does not exist rather than reporting that someone is suspended.

**A suspended member is turned away from `/espace-membres`** by the layout, and gets zero rows from the function regardless.

## 9. Testing

### Database — the security-critical layer

1. A **pending** member gets zero rows from `list_directory()`.
2. A **suspended** member gets zero rows.
3. **`anon` cannot execute it at all.**
4. A member who has hidden their phone has it returned as **`NULL` to other members** — asserted against the payload, not the rendered page. Task 7 proved data can sit in the flight payload while the screen shows nothing, so a test that reads the DOM cannot see this class of leak.
5. A member cannot update `bureau_role`, `titre`, `status` or `role` on their own row.
6. `set_member_titles` refuses a non-admin caller, **tested from a member session** — a `security definer` function that forgets its internal check looks fine and is not.
7. `set_member_titles` accepts `NULL` (clearing a title) and rejects an unknown value. The two halves of the `NULL` trap in §4.

**Negative control:** remove `is_approved_member()` from the function's `WHERE`, confirm test 1 fails, restore it. A security test that passes with the security removed manufactures confidence rather than providing it.

### End-to-end

A member sees another member's shared email and not their hidden phone; the header swaps to `Espace membres` once signed in; a signed-in member who is not a publisher sees no *Administration* link; a suspended member is refused at `/espace-membres`.

### Not tested

The header's pre-hydration state, beyond asserting that the server-rendered markup contains the `Connexion` link. Asserting on a specific intermediate frame would be testing React's scheduling rather than this code.

## 10. Deployment

Nothing human-only this cycle. One migration, applied with `npx supabase db push`.

The migration adds columns with defaults and does not backfill anything destructive: every existing member gets `email_public = true` and `phone_public = false`, which is the stated consent position, and a `phone` of `NULL`.

## 11. Later cycles

In dependency order:

1. **Events and calendar** — the substrate for the two below.
2. **Tournament inscriptions** — registrations against an event.
3. **Carpooling** — rides against an event.
4. **Members-only posts** — independent of the others; likely a visibility column on `posts` plus a policy, reusing the existing editor.
5. **Self-service email change** — once the club's domain is verified (§7).
6. **`cacheComponents` migration** — would let the header render server-side without making the public site dynamic (§3).
