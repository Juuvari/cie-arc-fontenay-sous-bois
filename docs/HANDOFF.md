# Handoff — Compagnie d'Arc de Fontenay-sous-Bois

Everything below needs a human. It is either an action I cannot take (creating
accounts, entering credentials, changing DNS) or a fact only the club can
confirm.

State at handoff: 22 commits on `feat/events-calendar`, 272 unit tests passing,
lint, typecheck and build clean. The site has been deployed since cycle 1.

---

## 1. Facts the club must verify before going live

These are in the site now. Some are carried over from the old Wix site and some
are marked as unconfirmed. **Nothing here was invented** — but some of it could
not be checked against a reachable source.

| What | Where | Status |
|---|---|---|
| Postal address, phone | `components/home/PraticalInfo.tsx`, `app/(public)/contacts/page.tsx` | Verified against the club's own `/contacts` page |
| Histoire — founding date, named individuals, 1978 absorption | `content/pages/la-compagnie/histoire.mdx` | Verified against the live site |
| Training venues and coaches | `content/pages/pratiquer/entrainement.mdx` | Verified against the live site |
| **Training schedule — two rows** | `content/pages/pratiquer/entrainement.mdx` | **UNVERIFIED.** Reconstructed from an ambiguous Wix grid |
| **Training hours** (the "Quand" block) | `components/home/PraticalInfo.tsx` | **Placeholder**, deliberately marked |
| **Board and honorary member names** | `content/pages/la-compagnie/direction.mdx` | **UNVERIFIED** — source page returned HTTP 503 on every attempt |
| **Inscription prices and forum dates** | `content/pages/pratiquer/inscription.mdx` | **UNVERIFIED** — same 503 |
| **École de tir price (57 €)** | `content/pages/pratiquer/ecole-de-tir.mdx` | **UNVERIFIED** — same 503 |
| **Event categories** | `supabase/migrations/0009_events.sql` | **UNVERIFIED** — confirm the four names with the club's assembly. Unlike the member titles, revising this is an `INSERT`/`UPDATE` in the Supabase dashboard, not a migration |

The two ambiguous schedule rows, specifically, are inside the Gymnase
Joliot-Curie block:

1. Which venue "Initiation adulte / perfectionnement jeune" belongs to.
2. Whether the second François Kerlidou entry covers 18h00–19h00, the
   18h00–20h30 "Archers confirmés" slot, or both.

The page carries a visible "Horaires à confirmer" callout telling readers to
contact the club before travelling. **Remove that callout once the club
confirms the schedule** — not before.

The board-member names matter most: they are real people, and the source page
was unreachable throughout. Have someone at the club read that page.

### The list of titles, once the members' area ships

Cycle 2 turns the club's titles into a fixed list in the database — a check
constraint, so adding one later means a migration. Confirm the wording before
that lands, not after.

**Fonctions au bureau** (these inflect — the label carries the inclusive form,
since one label serves whoever holds the office): capitaine/président,
lieutenant/vice-président, secrétaire général·e, secrétaire adjoint·e,
trésorier·ère général·e, trésorier·ère adjoint·e, commission travaux.

**Titres de tradition** (these are invariable — a woman who wins the tir is
*empereur*, and `direction.mdx` lists women as *Censeur*, *Roy* and
*Connétable*): censeur, officier de tir, porte-drapeau, porte-drapeau adjoint,
connétable, empereur, roy, roitelet.

Two things to check with the club: whether any title is missing, and whether
`direction.mdx`'s *Officier·ère de Tir* should lose its inclusive form to match
the rest of the tradition group.

---

## 2. Deployment

I did not do any of this. It needs accounts and credentials.

### Where production stands, as of 2026-08-07

Schema pushed through migration `0007`. **Two migrations are not yet on
production: `0008` (the member directory, cycle 2) and `0009` (events,
series and the agenda, this cycle).** Run `npx supabase db push` before
either feature will work at all — until then, the agenda and directory
pages are live in the deployed code but every query they make fails against
tables that don't exist yet on the production database.

**Google sign-in is live and verified by hand** — the one thing that could
not be tested locally at all.

**Email is on Resend's sandbox sender**, `onboarding@resend.dev`, pending the
club's own domain. This works, with one limit that matters: the sandbox sender
**only delivers to the address that owns the Resend account.** Every other
recipient is silently dropped. So password resets, email confirmations, the
contact form and the signup notification all reach the account owner and
nobody else.

**Do not onboard real members until the domain is verified.** If email
confirmation is on, a new member cannot sign in until they click a link they
will never receive — and you cannot tell them, because email is the broken
thing. Do not switch confirmations off to work around it: that check is what
catches a typo'd address, and approving someone whose address is wrong by one
character means they can never be contacted and their reset goes nowhere.

When the domain lands, three separate places need it — it is easy to do one
and forget another:

1. Verify the domain in Resend (SPF/DKIM DNS records).
2. Point Supabase's custom SMTP at Resend, with a from-address **at that
   domain**.
3. Set `CONTACT_SENDER` in Vercel to an address at that domain. This is a
   different setting from the SMTP configuration above.

Then verify by hand: a real password reset arriving in an inbox, and a real
signup producing an admin notification. Nothing in the test suite can see
either.

1. **Create the Supabase project.** Region `eu-west-3` (Paris) keeps member
   data in the EU. Then `npx supabase link --project-ref <ref>` and
   `npx supabase db push`.

2. **Set up Google sign-in.** The button is already in the code (on
   `/connexion` and `/inscription`), but it does nothing — clicking it starts
   an OAuth flow that will fail — until this is done. It cannot be tested
   locally: it needs a real Google Cloud OAuth client, which needs an account.

   - In [Google Cloud Console](https://console.cloud.google.com/), create a
     project (or use an existing one), configure the OAuth consent screen,
     and create an **OAuth 2.0 Client ID** of type "Web application".
   - Add this **authorised redirect URI**:
     `https://<project-ref>.supabase.co/auth/v1/callback` — the project ref
     from step 1. This is Supabase's own callback, not `/auth/callback` in
     this repo; Supabase exchanges the code with Google and then redirects
     the browser on to this app's `/auth/callback`.
   - In the Supabase dashboard, under Authentication → Providers, enable
     **Google** and paste in the client ID and client secret from the step
     above.
   - **Verify by hand once, after deployment:** click "Continuer avec
     Google" on the live site and confirm it lands on `/inscription/complement`
     for a new account. This is the one part of sign-in that automated tests
     cannot cover — a test that depends on Google's own login page fails for
     reasons unrelated to this code.

3. **Add the production URL to Supabase's Redirect URLs allowlist.** In the
   dashboard, under Authentication → URL Configuration, add the production
   domain covering both `/auth/callback` and the reset path (a single
   `https://<your-domain>/**` entry covers both, since password reset now
   routes through `/auth/callback` too — see `lib/recovery.ts`). Without this,
   **Google sign-in and password reset both silently fail**: Supabase's
   redirect allowlist drops the path and falls back to the bare site URL, the
   code is never exchanged, and the member lands on the home page as an
   anonymous visitor with no error anywhere. `supabase/config.toml`'s
   `additional_redirect_urls` only binds the local stack, so this step has no
   local equivalent to fall back on — it must be done by hand in the
   dashboard.

4. **Configure custom SMTP, pointing at Resend, before anyone relies on
   password reset.** Use the domain already verified for the contact form.
   Supabase's built-in email service is rate-limited to a handful of messages
   per hour and sends from a shared domain that spam filters distrust — it is
   documented as suitable for testing only. A password reset that hits that
   limit or lands in spam is a feature that looks like it works and does not,
   and the member has no way to tell you, because the broken thing is how you
   would contact them. Do this in the Supabase dashboard, under
   Authentication → SMTP Settings.

5. **Disable signup on the hosted project.** This is the important one.
   `supabase/config.toml` binds **only the local stack** — it does not
   configure the hosted project. In the dashboard, under Authentication →
   Providers, disable signups while leaving email/password sign-in enabled.

   Two settings that look similar are not: disabling *signup* is correct;
   disabling the *email provider* also disables sign-in, and would leave you
   unable to log in at all.

   If you skip this, anyone holding the public API key can register. They land
   as `member` and cannot publish — the database enforces that independently —
   but you would be accumulating unwanted accounts.

6. **Create publisher accounts** in the dashboard, one per person. The trigger
   assigns every new account the `member` role, which cannot publish. Promote
   each one:

   ```sql
   update public.profiles set role = 'author' where id = '<user-id>';
   ```

   Use `admin` for yourself. Give each person their own account rather than
   sharing one — posts are signed with the author's name, and access can be
   revoked individually.

7. **Deploy to Vercel** and set, for Production and Preview:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `CONTACT_RECIPIENT`,
   `CONTACT_SENDER`, `RATE_LIMIT_SALT`, `NEXT_PUBLIC_SITE_URL`.

   `RATE_LIMIT_SALT` must be a fresh random value — `openssl rand -hex 32`.
   Not the local one. The contact form refuses to run without it, deliberately.

   `CONTACT_SENDER` must be on a domain verified in Resend, or sending fails.

   These same two variables also gate the signup notification (`lib/notify-
   admins.ts`): when either is unset, a new signup still completes normally
   but no email goes out — nothing breaks, admins just have to check the
   pending badge instead. Once set, completing a profile sends one email,
   from `CONTACT_SENDER`, to the address of every `admin`-role account with
   `status = 'approved'` — each admin gets their own message, not a single
   message with every admin in `to:`. It is rate-limited to at most one every
   fifteen minutes (wall-clock buckets, so the wait is 0–15 minutes, not
   always 15) regardless of how many people sign up in that window; the
   message states only how many requests are waiting, not who they are. The
   badge in the admin navigation is unaffected by the rate limit and always
   shows the exact pending count.

8. **Point the new domain at Vercel.** Leave the existing domain on Wix until
   the club has reviewed the new site in production.

9. **Verify in production:** publish a post and see it appear; save a draft and
   confirm it 404s in a private window; upload a gallery photo; submit the
   contact form and confirm it arrives; open the site on a phone.

   Added this cycle, once `npx supabase db push` has landed migration
   `0009`:

   - Create an event in the admin and see it appear on both `/agenda` and
     the homepage's "Prochains événements".
   - Create a `membres`-visibility event and confirm it 404s when opened in
     a private window (signed out).
   - Cancel one date of a recurring series and confirm that date's
     occurrence disappears from the series on `/agenda` — and reappears if
     the cancellation is removed.
   - Give a cancelled date a reason, then confirm it is visible to a
     publisher on the series' admin edit page and to nobody else — a
     signed-out visitor or ordinary member has no route that reads
     `event_series_exceptions.reason` at all (see the grants comment in
     `supabase/migrations/0009_events.sql`).

---

## 3. Things that will break silently if you change them

- **Moving off Vercel breaks the contact form's rate limiter.** It keys on the
  `x-forwarded-for` header, which Vercel sets reliably. On ordinary Node or
  Docker hosting without a trusted proxy in front, the limiter stops working
  with no error and no sign anything changed.

- **Swapping the hero photo can break accessibility.** The hero text sits over
  the image with a measured worst case of 4.70:1 — above the 4.5:1 minimum, but
  not by much. A brighter photo drops it below. Re-run
  `node scripts/hero-contrast.mjs` after any change and check the reported
  worst case.

  This matters because the club wanted photos of members rather than equipment.
  Do swap the photo — just re-measure.

- **`npm test` deletes posts.** The test suite clears the `posts` table using
  the service-role key. There is now a guard refusing to run against anything
  but a local database, but **never put production credentials in
  `.env.local`.**

---

## 4. Known issues, deliberately not fixed

None of these block launch. Listed so nobody rediscovers them from scratch.

**Worth fixing soon**

- `gallery.spec.ts` and `publishing.spec.ts` insert fixtures with no teardown,
  so repeated local end-to-end runs fail on duplicates. Harmless in CI today,
  which starts a fresh database, but it produces confusing local failures.
- `tests/rls/events.test.ts` leaks fixtures the same way: `seedAgenda()` never
  tears down after itself, and the run's rows (fixed slugs like
  `agenda-public`) are left in the `events` and `event_series` tables. Worse
  than the two files above in one respect — its `beforeAll` "cleans up" by
  unconditionally deleting *every* row in both tables
  (`.delete().neq('id', ZERO)`), not just its own fixtures, so it self-heals
  on its own next run but would silently wipe any other agenda data present
  in the local database at the time it runs.
- An event whose `ends_at` falls exactly on a Paris month boundary (midnight,
  the first of a month) appears on **both** that month's calendar and the
  next one's. `listAgenda`'s overlap filter is `ends_at.gte.from`, and a
  month's `to` is the next month's `from` — an end exactly on that instant
  satisfies `gte` on both sides. Only matters for an event engineered to end
  at exactly 00h00 Paris on the 1st; ordinary events (ending mid-afternoon,
  or at 23h59) are unaffected.
- `contact_rate_limit` rows are never pruned. The table only grows.
- `app/admin/layout.tsx` discards the error from its profile lookup. It fails
  safe — a database blip denies access — but the person affected sees "Accès
  réservé" and will assume their account is broken.
- `profiles` is publicly readable including `role`, so the site can be used to
  enumerate its own admins. Nothing public reads that column.
- The mobile menu has no focus trap and does not return focus to its button on
  close. The gallery lightbox does both; the menu was never brought up to match.
- Cancelling an out-of-season date on a series (a date outside
  `season_start`–`season_end`, or not matching the series' weekday) is
  accepted by `addSeriesException` and silently inert — the row is written
  but `expandSeries` never generates an occurrence there for it to suppress.
  No validation error, no visible effect either way.
- `/admin/agenda` has no pagination. Fine at the club's current scale; would
  need addressing if the events and series lists grow large.

**Accepted as-is**

- 12 high-severity `npm audit` advisories, all in development-only dependencies
  of `create-next-app`. Forcing a fix downgrades Next.js. Recheck after the
  next Next.js release.
- Deleting a gallery image removes the database row but leaves the file in
  storage. Fine at the free tier's 1 GB; revisit if storage fills.
- The local-database guard added above matches on substring rather than parsing
  the hostname, and its error message in `tests/e2e/fixtures.ts` names the wrong
  function. Both cosmetic; a hosted Supabase URL will not contain "localhost".
- Two Tailwind arbitrary values survive (`text-[#111F17]`, `h-[420px]`) against
  an otherwise-clean named-token rule.

---

## 5. What was deliberately left out

From the original design, deferred to their own future cycles: the shared
competition calendar, carpooling, member accounts beyond publishing, migrating
the legacy blog posts, and competition results tables.

The database already carries the `member` role those features need. Cycle 3
added the homepage's "Prochains événements" section itself — it does not
merely leave a place for it.
