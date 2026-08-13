# Handoff — Compagnie d'Arc de Fontenay-sous-Bois

Everything below needs a human. It is either an action I cannot take (creating
accounts, entering credentials, changing DNS) or a fact only the club can
confirm.

State at handoff: `npm test` passes in full, lint, typecheck and build clean.
The site has been deployed since cycle 1. (A commit count and test count were
tried here in earlier drafts and went stale each time a fix wave added its own
commits — not worth repeating; run `npm test` yourself for the current number.)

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

### The list of titles

Cycle 2 turned the club's titles into a fixed list in the database —
`profiles_titre_check` in `supabase/migrations/0008_member_directory.sql` — so
adding or renaming one now means a migration, not a config change. Confirm the
wording with the club before that migration is written, since a mistake here
is more expensive to fix than it would have been before the list was fixed in
the schema.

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

### Where production stands, as of 2026-08-08

**Schema pushed through migration `0009`. Code deployed through cycle 4.**
Migrations `0008` (the member directory, cycle 2) and `0009` (events, series
and the agenda, cycle 3) both landed on 2026-08-08 and the club's webmaster
confirmed the site works.

**Migrations `0010` (permanences, cycle 5) and `0011` (external registration,
cycle 6) are outstanding.** Both must be pushed with `npx supabase db push`
**before or with** the code deploy, never after, and **in order** — `0011`
adds columns to `event_sessions` and a function that `0010` first creates. If
the code ships first, `list_event_sessions` and `list_public_sessions` do not
exist yet, the roster and public-registration RPC calls both error: every
signed-in member sees "Les permanences sont momentanément indisponibles."
The public-registration side is deliberately silent instead: `lib/public-sessions.ts`
recognises "undefined function" / "no grant yet" errors (Postgres `42883`,
`42501`, PostgREST `PGRST202`) as "this feature is not on this database yet"
rather than an outage, so a visitor sees no "Inscription" section at all —
the same as before this feature shipped — on every event page, including
events that have no permanences and never will. Run both migrations first,
in order, or in the same breath as the deploy — do not let the code get
ahead of them.

Cycle 4 (the visual cleanup) added no migration at all, so nothing about it
depends on the schema.

**Every remaining item in this section is about email**, below. That is the
only thing still standing between the site and real members.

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

1. **Create the Supabase project — done. Two migrations are outstanding.**
   Region `eu-west-3` (Paris) keeps member data in the EU. The project
   exists, is linked, and the schema is pushed through `0009`. **Migrations
   `0010` (permanences, cycle 5) and `0011` (external registration, cycle 6)
   have not been pushed** — run `npx supabase db push` before or with the
   deploy of that code, in that order, for the reason given under "Where
   production stands" above. A git push and a schema push are separate
   actions and neither implies the other, and Vercel does the first one for
   you automatically while the second waits on a human.

2. **Set up Google sign-in — done, verified by hand.** The button is in the
   code (on `/connexion` and `/inscription`); the flow below is what makes it
   work rather than fail. It could not be tested locally — it needs a real
   Google Cloud OAuth client, which needs an account — so this was verified
   by hand after deployment instead.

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
   - **Verified by hand:** clicking "Continuer avec Google" on the live site
     lands on `/inscription/complement` for a new account. This was the one
     part of sign-in that automated tests could not cover — a test that
     depends on Google's own login page fails for reasons unrelated to this
     code.

3. **Add the production URL to Supabase's Redirect URLs allowlist — done.**
   This has to be in place for Google sign-in to complete at all (below), and
   Google sign-in is verified working, so this step is done. In the
   dashboard, under Authentication → URL Configuration, the production
   domain is added covering both `/auth/callback` and the reset path (a
   single `https://<your-domain>/**` entry covers both, since password reset
   routes through `/auth/callback` too — see `lib/recovery.ts`). Without
   this, **Google sign-in and password reset both silently fail**: Supabase's
   redirect allowlist drops the path and falls back to the bare site URL, the
   code is never exchanged, and the member lands on the home page as an
   anonymous visitor with no error anywhere. `supabase/config.toml`'s
   `additional_redirect_urls` only binds the local stack, so this step had no
   local equivalent to fall back on — it had to be done by hand in the
   dashboard, and was.

4. **Custom SMTP, pointing at Resend, is configured — done, but still on the
   sandbox sender.** Supabase's built-in email service is rate-limited to a
   handful of messages per hour and sends from a shared domain that spam
   filters distrust — it is documented as suitable for testing only, which is
   why this was done ahead of anyone relying on password reset. It is not yet
   pointed at the club's own domain, because that domain is not verified yet
   (see "Where production stands" above) — it is on Resend's sandbox sender
   for now, with the one-recipient limitation described there. Once the
   domain is verified, update the from-address here to match (see the
   three-place list above). This was done in the Supabase dashboard, under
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

7. **Deploy to Vercel — done, and ongoing.** The site has been deployed since
   cycle 1 (see "Where production stands" above), and each push redeploys it;
   this is not a one-time step to re-run. For Production and Preview, set:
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

   Added by cycle 3. Migration `0009` is on production as of 2026-08-08, so
   these can be done now:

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

   Added by cycle 4 (the visual cleanup). **These need no migration** — that
   cycle changed presentation only, so they can be checked the moment the
   code deploys, independently of `db push`:

   - The header shows five items. `Vie de la compagnie` opens `/actualites`
     and stays underlined on `/agenda` and `/galerie` too.
   - The sub-navigation strip appears on all three of those pages and on a
     detail page under each, marking the right one as current.
   - The footer's "Plan du site" still lists Actualités, Agenda and Galerie.
     They moved under a group heading; if any is missing, the footer lost it.
   - `Connexion` is a bordered button, clearly not one of the nav links.
     Signed in, the header has exactly one control on the right, and
     `Espace membres` lives inside its menu.
   - On `/agenda?vue=grille`, click an event: the calendar splits open at
     that event's week and shows its summary. Click it again to close.
   - Do that for an event spanning two months, viewed from its **second**
     month. The band must open on the first row of that month. If it opens
     nothing, the placement rule has drifted (see §3).

   Added by cycle 5 (permanences). **These need migration `0010`** — push it
   before or with the code deploy (see "Where production stands" above), then
   check:

   - Open a public event as a signed-in approved member and see a
     "Permanences" section, if the event has sessions.
   - Open the same event signed out: no "Permanences" section anywhere in
     the page source, not even an empty one.
   - Sign up for a half-day and see your name and the count update; remove
     yourself and see both revert.
   - As a board member, suspend a test account signed up for a half-day and
     confirm their name drops off that session's roster and the count goes
     down — while the session itself still appears, target and note intact.
   - In `/admin/agenda/[id]/permanences`, generate a range of half-days,
     edit one's target and note, add a member by hand, then delete a
     half-day and confirm the confirm dialog names what it destroys —
     **including any visiting archers' registrations**, added by cycle 6:
     `session_registrations` cascades from the same `event_sessions` row, so
     deleting a half-day that has been open to the public erases their
     names, emails, phones and clubs too, not only the member roster.
   - Delete an event that has permanences from `/admin/agenda` and confirm
     the confirm dialog names the permanences, the members' signups **and
     the visiting archers' registrations** it takes with it. This is the
     dialog that matters most: §4 makes deleting a past event the club's
     retention mechanism, so this is the one confirmation a board member
     reads before erasing strangers' personal data.

   Also added by cycle 5: four questions the club has not yet answered
   (spec §9). None of them block launch — the schema holds whatever the
   answers turn out to be — but the roster is not fully truthful until
   they're settled. **Do not answer these from this document; ask the
   board:**

   - How many people should staff a half-day? The `target` default of `1`
     is a placeholder, marked as one on the admin generator screen ("À
     confirmer avec le bureau.").
   - What hours does a permanence run? If the club has standard hours,
     they belong in each session's `note` — nothing in the schema assumes
     a start or end time.
   - What are the prix général's real dates for the coming season? Needed
     before any session is generated on production.
   - Are both half-days (matin and après-midi) staffed every day it runs,
     or only some? This only changes which boxes the admin ticks in the
     generator, not the schema.

   Added by cycle 6 (external registration). **These need migration `0011`**
   — push it, after `0010`, before or with the code deploy, then check:

   - Tick "Ouvert au public" on a half-day with a places number, open that
     event's page signed out, and confirm an "Inscription" block appears
     with a form for that half-day. **If nothing at all appears, wait a
     minute and reload before concluding the migration failed.** PostgREST
     caches the database schema, and for a short window after
     `npx supabase db push` it does not yet know the new function. The site
     deliberately renders nothing rather than an error in that case — it
     cannot tell "not deployed yet" from "this event has no public
     sessions", and a false "momentanément indisponibles" on every event
     page would be worse. It heals itself; no action is needed.
   - Register through that form and see a confirmation naming the date and
     half-day; try the same email again and see "Vous êtes déjà inscrit…";
     fill every place and see "Complet" with no form.
   - Open a half-day that has never been ticked "Ouvert au public" (an
     ordinary members-only permanence, including a range-gardening one) and
     confirm no "Inscription" block, and no form, mentions it anywhere.
   - As a publisher, open `/admin/agenda/[id]/permanences` and confirm the
     registrant's name, email, phone and club appear next to the half-day
     they registered for, and that removing them there drops their place.

   Also added by cycle 6: four questions the club has not yet answered.
   None of them block launch — the schema and the form work regardless of
   the answers — but the feature is not fully truthful until they're
   settled. **Do not answer these from this document; ask the board:**

   - How many archers may a half-day open to the public actually take?
     `public_capacity` has no default beyond `0` (closed) — each session's
     number is set by hand on the admin screen, per half-day, with no
     club-wide figure behind it.
   - Do visiting archers pay anything, and if so how and when — at the
     door, by transfer beforehand, not at all? Nothing in this cycle
     collects or records a payment.
   - What should the confirmation email actually say? It sends today with a
     generic confirmation (date, half-day, event) and no club-specific
     wording — and while Resend stays on its sandbox sender, it usually
     does not send at all (see "Email" below); the on-screen confirmation
     is what a registrant actually sees.
   - How long may a visiting archer's name, email, phone and club be kept?
     **The retention mechanism already exists and needs no further code:**
     `session_registrations` cascades from `event_sessions`, which cascades
     from `events` — deleting a past event erases every visiting archer's
     details registered against it, in the same action that already clears
     its member roster. The board should delete each season's past events
     once the season is over; nothing does this automatically today.

---

## 3. Things that will break silently if you change them

- **Loosening `parseOpen`'s slug pattern breaks every link on the calendar.**
  `lib/agenda-params.ts` validates `?ouvert=` against
  `^[a-z0-9]+(?:-[a-z0-9]+)*$`. That regex is not decoration: `Agenda.tsx`
  interpolates the value straight into query strings **without**
  `encodeURIComponent`, so it is the regex alone that keeps `&`, `#`, `/`
  and `%` out. Widen the pattern — to allow accents, say — and a crafted
  URL can inject a second `vue` or `mois` into every link the page builds.
  If you ever need a looser pattern, add the encoding in the same commit.

- **The calendar band and the day cells must agree on where an event sits.**
  Both call `placementKey` in `lib/month-grid.ts`, which places an event
  that began in an earlier month on the displayed month's first day. If
  anyone re-derives that rule in the component instead — bucketing by the
  event's real `starts_at` — a multi-week event like the prix général still
  draws in the grid but its band silently opens nothing, because the week it
  looks for is in a different month. Cycle 3 shipped this exact defect in
  its sibling form; the single shared function is what prevents a repeat.

- **Moving off Vercel breaks the contact form's rate limiter — and the
  external-registration one.** Both key on the `x-forwarded-for` header,
  which Vercel sets reliably. On ordinary Node or Docker hosting without a
  trusted proxy in front, the contact limiter (`lib/rate-limit.ts`) simply
  stops working with no error and no sign anything changed — but
  `registration-actions.ts` is worse off: it has no such silent-fail
  fallback, it falls back to the literal string `'inconnu'` for the IP. That
  is not "no limiting" — it is one shared bucket. Every visitor to the whole
  site would draw from the same five-per-hour allowance
  (`lib/registration-rate-limit.ts`), so a handful of legitimate
  registrations from different people could lock the entire site out of the
  external-registration feature for an hour. Fine on Vercel today; would not
  be fine anywhere else.

- **Swapping the hero photo can break accessibility.** The hero text sits over
  the image with a measured worst case of 4.70:1 — above the 4.5:1 minimum, but
  not by much. A brighter photo drops it below. Re-run
  `node scripts/hero-contrast.mjs` after any change and check the reported
  worst case.

  This matters because the club wanted photos of members rather than equipment.
  Do swap the photo — just re-measure.

- **`npm test` deletes posts, and all events and event series.** The test
  suite clears the `posts` table using the service-role key. It also clears
  `events` and `event_series` in full: `tests/rls/events.test.ts`'s
  `seedAgenda()`, run from `beforeAll`, unconditionally deletes every row in
  both tables before seeding its own fixtures — not just its own rows. A
  reviewer hit this for real and lost seeded agenda data. There is now a
  guard refusing to run against anything but a local database, but **never
  put production credentials in `.env.local`.**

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
- `contact_rate_limit` rows are never pruned, and neither are
  `registration_rate_limit`'s. Both tables only grow.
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
