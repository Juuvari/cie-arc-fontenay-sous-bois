# Member Accounts — Lifecycle

**Date:** 2026-08-01
**Status:** Approved, ready for implementation planning
**Cycle:** 1 of 2 (see §12)

---

## 1. Context

The site currently has no member accounts. Two to four people publish articles; everyone else is an anonymous visitor. Signup is disabled in Supabase Auth, which is what prevents anyone registering.

The club wants a members' area — shared competition calendar, carpooling, tournament sign-ups, private posts. Every one of those assumes a member exists, has been vetted, and has a profile. Building them against a half-formed account model would mean reworking each in turn.

This cycle builds the account lifecycle: how someone gets in, how they are vetted, and how they are managed. It does **not** build member-facing content.

**Language:** French throughout. This document is in English; all user-facing strings and route segments are French.

## 2. Scope

### In scope

- Self-service signup, email/password and Google
- Admin approval before an account becomes usable
- Password reset
- An admin screen for approving, suspending, deleting, and setting roles
- Moving login from `/admin/login` to a shared `/connexion`

### Out of scope — cycle 2

Member profile page, extended profile fields, per-field visibility, the member directory. The club-role list is deliberately undecided; it is indicative and non-functional, and settling it before members use the system would freeze a guess.

### Out of scope — later cycles

Calendar, carpooling, tournament sign-ups, private posts.

## 3. The security posture changes

Today nobody can create an account. That is the outer wall.

Enabling signup — required for any of this, and unavoidable with Google, since anyone with a Google account can authenticate — removes that wall. Supabase has no native "pending" state to hold new users in.

Protection therefore moves inward: **an account exists but is inert until approved.** The approval gate becomes security-critical rather than a convenience. It is enforced in Postgres, not in the UI, for the same reason draft posts are: a server action is reachable without any page rendering, so a UI check protects nothing.

## 4. Data model

`profiles` gains four columns:

| Column | Type | Notes |
|---|---|---|
| `status` | text | `pending` \| `approved` \| `suspended`, default `pending`, checked |
| `signup_message` | text | The applicant's introduction. Nulled on approval |
| `approved_at` | timestamptz | Nullable |
| `approved_by` | uuid | FK → `profiles`, nullable, `on delete set null` |

`status` is separate from `role` deliberately. Folding "pending" into `role` would break the existing publisher check and make states like "suspended admin" unrepresentable.

### Helper functions

All `security definer` with `set search_path = public, pg_catalog`, following the existing `is_publisher()`.

- `is_approved_member()` — signed in, `status = 'approved'`
- `is_admin()` — approved **and** `role = 'admin'`
- `is_publisher()` — **modified** to require `status = 'approved'` alongside `role in ('author','admin')`

**The `is_publisher()` change is the highest-risk edit in this cycle.** Without it, a suspended author retains full write access to articles, the gallery, and media storage — the database would still say yes. Suspension must beat role, always. It is a function the whole site already depends on, so it carries its own test and negative control (§10).

### Reads

`anon` receives column-scoped `SELECT` on `id` and `display_name` only. That is what article bylines need and nothing more.

This also closes a deferred issue from the original build: `profiles` was publicly readable including `role`, so the site advertised who its admins were.

`authenticated` receives column-scoped `SELECT` on `id`, `display_name`, `role`, `status`, `created_at`, `signup_message`, `approved_at` and `approved_by` — with **row** policies restricting which rows those columns can be read from: your own row, or every row when `is_admin()`.

Granting a column to `authenticated` is safe here only because the row policies are narrow. A member can read `status`, but only their own. This is the constraint cycle 2 must respect (§12): widening the row policy so members can see each other would also expose `status` and `signup_message`.

### Writes — and why admin writes cannot be a table grant

Postgres column grants are per-role, not per-row. `authenticated` covers members and admins alike. Granting `UPDATE(status, role)` to `authenticated` would combine with the existing "update your own row" policy to let any member set their own status to `approved` and role to `admin` — reintroducing precisely the privilege escalation closed during the original build.

Therefore:

- `authenticated` keeps only `grant update (display_name)`.
- Every administrative action — approve, refuse, suspend, reinstate, set role — is a `security definer` function that checks `is_admin()` internally.

The privilege lives in the function, not in the caller's grants.

## 5. Routes

| Route | Purpose |
|---|---|
| `/connexion` | Login: email/password, Google, link to password reset |
| `/inscription` | Signup: email/password, Google |
| `/inscription/complement` | Name and introduction, after authentication |
| `/compte/en-attente` | Waiting page |
| `/mot-de-passe/reinitialisation` | Request a reset |
| `/mot-de-passe/nouveau` | Set a new password from the emailed link |
| `/auth/callback` | OAuth code exchange |
| `/admin/membres` | Management screen |

`/admin/login` permanently redirects to `/connexion`. It stopped being an admin-only door the moment members can log in, and this sets up the eventual arrangement where admins simply see an extra link into `/admin`.

## 6. Signup and approval flow

1. The applicant signs up with email and password, or with Google. Either way they are authenticated with `status = 'pending'`.
2. They are sent to `/inscription/complement` for their name and a short introduction. This is a separate step because a Google user never sees a signup form, so it is the only place the information can be collected. They cannot proceed past it — otherwise approval requests arrive with no name attached.
3. They see `/compte/en-attente`, which distinguishes **email not yet confirmed** from **confirmed, awaiting the club**. Conflating the two produces the "I signed up and nothing happened" support email.
4. Admins are notified (§7). The pending count appears in the admin navigation.
5. Approval sets `status`, records `approved_at` and `approved_by`, and clears `signup_message`.

**Email confirmation stays on.** Admin approval is the real gate, so confirmation is not doing security work — it catches typos. Approving someone whose address is wrong by one character means you can never contact them and their password reset goes nowhere.

## 7. Notification

On signup, approved admins receive an email at their own addresses, and a pending count appears in the admin navigation.

**The notification is rate-limited and aggregating** — "3 nouvelles demandes" rather than three emails. Signup is now open to the internet, so a script could create hundreds of pending accounts; without this, that floods the admins' inboxes. The badge remains exact, being only a count.

Delivery reuses the existing Resend integration.

## 8. Google, password reset, and email delivery

### Google

Configured in the Supabase dashboard against a Google Cloud OAuth client. That requires account creation and secrets, so it is a human deployment step (§11). In the application it is one callback route exchanging the authorisation code for a session.

If someone registers with email and password and later signs in with Google using the same address, Supabase links the identities when the email is verified — one account, two ways in. If linking fails they receive a French message pointing them back to their original method, not a raw error.

A Google-only user has no password. Cycle 2's account page must not offer them a password change that cannot work.

### Password reset

Two pages: request, then set. The request page always responds "si un compte existe avec cette adresse, un e-mail vient d'être envoyé", regardless of whether the address is registered — otherwise the form becomes a way to test which members have accounts. Same reasoning as the deliberately vague login error.

### Email delivery

**Supabase must be pointed at Resend via custom SMTP.** The built-in email service on hosted projects is rate-limited to a handful of messages per hour and sends from a shared domain; Supabase documents it as suitable for testing only.

A password reset that hits a rate limit or lands in spam is a feature that appears to work and does not — and the member cannot tell you, because the broken thing is how you would contact them. The domain verified for the contact form is reused.

## 9. Admin management screen

`/admin/membres`, in two parts: pending requests (name, email, introduction, date), then existing members with role and status.

Actions: approve, refuse, suspend, reinstate, change role, delete permanently.

**Refuse deletes the account** rather than storing a "rejected" record. Someone who is not a member should not leave a permanent trace; if they reapply, that is a conversation rather than a data problem.

### The last-admin guard

Nothing in the obvious implementation stops an admin demoting themselves, suspending themselves, or deleting the only other admin — leaving nobody able to administer the site. Recovery means writing SQL in the Supabase dashboard.

Every administrative function refuses any action that would leave zero approved admins, with a clear French explanation rather than a generic failure.

### Deletion requires the service role

Removing the profile row is not enough: the Supabase auth user is a separate record, and leaving it means the person can still authenticate into an account with no profile. Deleting an auth user needs the service-role key, which a database function cannot use — so deletion is a server action using the privileged client.

This is the **second** place in the application that touches that key, after the contact form's rate limiter. It stays server-only, never in a `NEXT_PUBLIC_` variable, never imported by a client component. A service-role key reaching the browser bypasses every policy in this document, so the review must assert this specifically.

The confirmation warns when the member has written articles: those survive but lose their byline.

## 10. Testing

### Database policy tests — the security-critical layer

1. **A suspended author cannot write posts.** The `is_publisher()` change.
2. **Anonymous visitors can still read `display_name`.** The column grants tighten `profiles` considerably; breaking this removes every article byline on the public site, quietly, because a missing author name looks like a styling choice.
3. A pending member cannot read other members' rows.
4. A member cannot update their own `status`.
5. A member cannot update their own `role`.
6. A member cannot successfully call any administrative function. Each is tested from a member session, not only an admin one — a `security definer` function that forgets its internal check looks fine and is not.
7. Anonymous visitors cannot read email, `status`, or `signup_message`.

**Negative control:** revert the `is_publisher()` change, confirm test 1 fails, restore it. A security test that would pass with the security removed manufactures confidence rather than providing it.

### Unit

The last-admin guard, as a pure function over a set of admins and a proposed action.

### End-to-end

Signup through approval to access; the complement step cannot be skipped; `/admin/login` redirects; password reset returns an identical response for known and unknown addresses.

### Not tested

Google's own OAuth flow and email deliverability. Both are external; a test depending on Google's login page fails for reasons unrelated to this code. The callback route's error handling is tested; Google's side is verified by hand once, during deployment.

## 11. Deployment steps (human-only)

1. **Create a Google Cloud OAuth client** — consent screen, credentials, and the Supabase callback URL. Enable the Google provider in Supabase with the client ID and secret.
2. **Re-enable signup** in Supabase Auth. This is the wall coming down; §3 and §4 are what replace it.
3. **Configure custom SMTP** pointing at Resend, using the already-verified domain.
4. **Verify by hand:** a real Google sign-in, and a real password reset arriving in an inbox.

## 12. Cycle 2

Member profile page, extended fields, per-field visibility, and the members-only directory.

One interaction to carry forward: the directory will let members read each other's rows. The row policies in this cycle restrict members to their own row, so cycle 2 must expose the directory through a view or function returning only fields marked visible — not by relaxing the row policy on `profiles`, which would also expose `status` and `signup_message`.
