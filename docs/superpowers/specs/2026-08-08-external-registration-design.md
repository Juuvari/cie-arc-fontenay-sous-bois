# Inscription externe — visiting archers register for a public half-day

**Date:** 2026-08-08
**Cycle:** 6 (see §11 for what follows)
**Status:** approved, ready for a plan
**Builds on:** cycle 5's permanences (`docs/superpowers/specs/2026-08-08-session-rosters-design.md`)

---

## 1. What this is

The prix général is shot by archers from other clubs. Today they have no way
to say they are coming, and the club has no way to know how many targets to
prepare.

This cycle lets a person with no account register for a half-day that the
board has opened to the public: their name, email, phone and club, against one
session, with a confirmation on screen and by email.

**The club is real. Never invent a date, a time, a price, a person's name or a
number of people.** Every unconfirmed value is listed in §10 as a question.

### The constraint that outranks the feature

Cycle 5's permanences are already used for more than the prix général — the
club runs them for range gardening too, and will for other things. **The
generality of `event_sessions` is a feature, not an accident, and this cycle
must not erode it.**

Concretely: the two new columns default to "closed", every existing session
keeps its exact current behaviour, and nothing anywhere may assume a session
belongs to the prix général. §8 makes this a named test rather than an
intention.

---

## 2. Scope

**In:**

- `public_registration` and `public_capacity` on `event_sessions`
- `session_registrations` — one visiting archer against one session
- A public registration form on the event page, for people with no account
- `register_for_session()` — the only writer, capacity enforced under a lock
- `list_public_sessions()` — a thin, anonymous-safe projection
- Rate limiting, a honeypot, and a one-place-per-email constraint
- A confirmation email, written as a sample the club can rewrite
- Publisher management of the list; a count for members

**Out, deliberately:**

- **A waiting list.** A second workflow with its own states and emails. The
  board can phone whoever they like when a place frees up.
- **Self-service cancellation.** No account means no session, so cancelling
  would need a per-registration token in a URL — a bearer credential with the
  same revocation problem that keeps iCal export out of the roadmap. An
  archer phones or emails; a publisher deletes the row.
- **Payment.** Not asked for, and it would drag in a processor.
- **Any change to how members staff a session.** The member roster is
  untouched.

---

## 3. Security posture

Cycle 3's spec called external registration "anonymous writes — a new
security posture." Having read `supabase/migrations/0003_contact_rate_limit.sql`,
that is not the posture this project uses, and this cycle does not introduce
it.

**`anon` never touches the database.** The contact form's rate-limit table has
RLS enabled with **no policies at all** and grants to `service_role` only. The
visitor talks to a server action; the action writes with the service role. The
browser never holds a credential that can write.

This cycle extends exactly that:

- `session_registrations` gets RLS, **no `anon` grant, no `anon` policy**. A
  crafted PostgREST request from a browser cannot reach the table.
- `register_for_session()` has execute revoked from `public`, `anon` **and**
  `authenticated`, and granted to `service_role` only. A signed-in member
  cannot register outsiders through the API either.
- The server action does honeypot, rate limit and field validation, then calls
  the function.

### The invariant this bends, stated plainly

The project's rule is that access control lives in Postgres and is never
re-checked in application code. Here the *caller* is anonymous, so there is no
`auth.uid()` to police and the service role bypasses RLS by definition. The
server action becomes a gate.

Three things keep that honest:

1. The action is the **only** writer, and it does one thing.
2. **Authorisation and capacity live in the function, not the action.**
   Whether a session is open, and whether a place remains, are decided by
   Postgres under a row lock (§5). The action never counts and never judges.
3. Everything the action *does* own — the honeypot, the rate limit, the field
   shapes — is anti-abuse, not access control. Getting it wrong lets spam in;
   it cannot expose a row.

### Anti-abuse

- **Honeypot.** A hidden field that must arrive empty. No third party, no
  cookie, no consent banner, and nothing for a human to solve. Deliberately
  not a CAPTCHA: that adds a processor, a consent question, and an
  accessibility barrier for a club form.
- **Rate limit**, reusing cycle 1's hashed-IP pattern — a salted SHA-256 of
  the IP, never the address. A new `registration_rate_limit` table of the same
  shape as `contact_rate_limit`, rather than adding a column to the working
  one: the contact form is live and this cycle should not be able to break it.
  **Five registrations per hour per hashed IP.** A family sharing one
  connection can still register several archers; a script cannot fill a
  session.
- **One place per person**, as a unique index on `(session_id, lower(email))`.

**This limiter fails CLOSED, unlike the contact form's, which fails open.**
That difference is deliberate and must not be "corrected" later. A dropped
contact enquiry is recoverable — the sender can phone. A session filled with
junk under a hard cap takes real places from real archers and needs manual
cleanup before the event.

---

## 4. Schema

New migration `0011`. **Migration `0010` is merged and being pushed to
production; treat it as immutable.**

```sql
-- Default to closed. Every existing session — including the club's range
-- gardening permanences — keeps its exact current behaviour, and nothing
-- here assumes a session belongs to the prix général.
alter table public.event_sessions
  add column public_registration boolean not null default false,
  add column public_capacity smallint not null default 0
    check (public_capacity >= 0);

create table public.session_registrations (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.event_sessions on delete cascade,
  first_name text not null,
  last_name  text not null,
  email      text not null,
  phone      text not null,
  club       text not null,
  created_at timestamptz not null default now()
);

-- 'Jean@club.fr' and 'jean@club.fr' are the same archer. Without the
-- lower(), one place per person would be enforced only by the form.
create unique index session_registrations_one_per_email_idx
  on public.session_registrations (session_id, lower(email));

create index session_registrations_session_idx
  on public.session_registrations (session_id, created_at);
```

**Fields deliberately not collected:** date of birth, address, licence
number. Visiting archers may be minors, and every field not collected is one
that cannot leak. Name, email, phone and club are what the board needs to run
the day.

**Retention is the cascade.** Registrations die with their session, and
sessions die with their event, so deleting the event after the season erases
the visiting archers' details. §10 puts that in HANDOFF as a board
instruction, since a schema cannot remind anyone to do it.

---

## 5. Taking a place

A "count, compare, insert" in the server action has a race: two archers
submit together, both read 11 of 12, both insert, and thirteen people arrive
for twelve targets. Under a hard cap that is the feature failing quietly.

So the write is one function, and it takes a row lock.

```sql
create function public.register_for_session(
  p_session_id uuid,
  p_first_name text,
  p_last_name  text,
  p_email      text,
  p_phone      text,
  p_club       text
) returns text                    -- 'ok' | 'complet' | 'ferme' | 'doublon'
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_open     boolean;
  v_capacity smallint;
  v_taken    integer;
begin
  -- The lock is the whole point: it serialises concurrent registrations for
  -- THIS session, so two callers cannot both read 11 of 12 and both insert.
  -- Postgres, not the server action, is what makes the cap true.
  select public_registration, public_capacity
    into v_open, v_capacity
    from public.event_sessions
   where id = p_session_id
     for update;

  -- One answer for "no such session" and "not open": a stranger must not be
  -- able to probe which session ids exist.
  if not found or not v_open then
    return 'ferme';
  end if;

  select count(*) into v_taken
    from public.session_registrations
   where session_id = p_session_id;

  if v_taken >= v_capacity then
    return 'complet';
  end if;

  insert into public.session_registrations
    (session_id, first_name, last_name, email, phone, club)
  values (p_session_id, p_first_name, p_last_name, p_email, p_phone, p_club);

  return 'ok';
exception
  -- Turns the unique index into a message instead of a 500.
  when unique_violation then
    return 'doublon';
end;
$$;

revoke execute on function public.register_for_session(uuid, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.register_for_session(uuid, text, text, text, text, text)
  to service_role;
```

The action maps the four return values to French: `ok` to a confirmation
naming the date and slot, `complet` to "cette demi-journée est complète",
`ferme` to "les inscriptions ne sont pas ouvertes pour cette demi-journée",
`doublon` to "vous êtes déjà inscrit à cette demi-journée".

---

## 6. Reading

### `list_public_sessions(p_event_id uuid)` — for anyone

```sql
returns table (
  id uuid,
  session_date date,
  slot text,
  note text,
  places_restantes integer
)
```

Returns **only** sessions whose `public_registration` is true, and only
arithmetic: places left, never a name, an email, or anything about who staffs
the session. `stable security definer`, `set search_path = public, pg_catalog`,
execute granted to `anon` and `authenticated`.

Two projections over one table, each shaped to its audience. `list_event_sessions`
keeps the member roster and stays members-only; this one exposes a count and is
public. Neither may grow the other's fields.

**The `note` becomes public when the box is ticked.** It is written by the
board and already shown to members ("accueil à partir de 9h"), but ticking
`Ouvert au public` publishes it to anyone. The admin screen must say so beside
the checkbox, so a note written for members is not exposed by a later tick.

### The publisher's read

`list_event_sessions()` gains `public_registration`, `public_capacity` and
`registration_count` — a count only, so the members' block can render "12
archers inscrits" without holding anyone's details.

**This changes the function's return type, so `create or replace` will fail.**
Postgres refuses to replace a function whose `returns table (...)` signature
differs. Migration `0011` must `drop function public.list_event_sessions(uuid)`
and create it again — re-issuing its `revoke`/`grant` lines, since dropping
takes the grants with it. Forgetting the re-grant leaves every member's roster
empty with no error at the call site.

The registrants themselves come from a separate `list_session_registrations(p_session_id uuid)`,
`stable security definer`, carrying `is_publisher()` in its WHERE clause — the
same shape as `list_series_exceptions()`. A member who is not a publisher gets
an empty set, not an error.

---

## 7. The three surfaces

### 7.1 The visiting archer — `/agenda/<slug>`, signed out

A block appears when `list_public_sessions` returns anything, so an event with
no public session is untouched. Per session: the date in French, the slot, the
note, and places remaining. A full session shows "complet" and no form.

The form asks prénom, nom, email, téléphone, club — all required — plus the
honeypot, plus one line of French stating the purpose of the details and how
to have them removed. **Corrected after the spec was written:** the shipped
copy does not promise automatic deletion after the event — there is no such
mechanism — it says the details serve only this event's organisation and
invites the archer to write in to have them removed. Deletion in practice
happens when the board deletes the past event itself (§9's retention
answer), an action the archer cannot see or trigger.

On success the page names the date and slot back in words: *"samedi 16 mai
2026, matin"*. **That on-screen confirmation is what the archer can actually
rely on**, which matters while email is still on the sandbox sender (§9).

### 7.2 The member

The roster block is unchanged, plus one line per public session:
`12 archers inscrits`. A count, never a list. The whole membership does not
need the contact details of visiting archers who never agreed to that.

### 7.3 The publisher — `/admin/agenda/[id]/permanences`

Per session, on the existing screen: an `Ouvert au public` checkbox and a
`Places` number, saved by the existing `updateSession` action. Below, the
registrant list — name, email, phone, club, date registered — with a delete
per row.

**Delete is how a cancellation happens.** An archer who phones is removed by
the board and their place returns to the pool.

---

## 8. Testing

### The two tests that carry the design

**Concurrency.** Two simultaneous `register_for_session` calls on a session
with one place left must yield exactly one `ok` and exactly one `complet`. Two
`ok`s means the lock is not working and the cap is decoration. Mutation check:
remove `for update` and confirm this test goes red. If it does not, the test
is theatre — say so rather than restoring and moving on.

**The generality guard.** A session created with the defaults
(`public_registration = false`, `public_capacity = 0`) must behave exactly as
it does today: `list_public_sessions` returns nothing for it, the public block
does not render, and the member roster is unchanged. **This is the club's
range-gardening permanence**, and this test is what fails if a later cycle
starts assuming every session belongs to the prix général.

### RLS suite

The persona matrix — anonymous, pending, suspended, approved member,
publisher — with real rows present so no assertion passes by emptiness:

1. `anon` reads zero rows from `session_registrations`; assert the error is
   non-null, so the test names whether the GRANT or a policy refused.
2. An approved member reads zero rows from `session_registrations` directly.
3. `anon` and `authenticated` are both refused execute on
   `register_for_session`.
4. A non-publisher gets an empty set from `list_session_registrations`,
   while a publisher gets the rows.
5. `list_public_sessions` returns a closed session to nobody, and an open one
   to `anon` — with no member name anywhere in its output.

### Unit

Field validation (each field required, email shape, honeypot must be empty,
field-length bounds), the four return values mapped to their French messages,
and the email template rendered for a known session, asserting the French date
and slot appear — so a template edit that breaks the date is caught.

### End-to-end

An anonymous visitor registers and reads the date back on screen; the same
email twice is told so; a session without the box shows no form; the admin
sees the registrant. Plus the leak test this project runs on every
members-only surface: the anonymous page carries no member name and no roster.
`afterAll` deletes the event it creates, as cycle 5's spec does.

### Mutation checks, named in the plan

- Remove `for update` → the concurrency test must go red.
- Grant `anon` select on `session_registrations` → assertion 1 must go red.
- Drop `and v_open` from the function → the `ferme` test must go red.

Record which test **actually** fails. Three cycles running, the prediction has
been the unreliable part.

---

## 9. Email

A plain-text French confirmation, sent after the write succeeds, naming the
event, the date, the slot and the place, and saying to contact the club to
cancel. Written as a **sample the club can rewrite** — the wording lives in
one template function with no logic in it, so editing the text cannot break
the send.

**A failure is logged and swallowed. The registration stands.** Losing a real
booking because a mailer hiccuped is worse than a missing email, and the
on-screen confirmation already carries the date.

**The blocker, stated once and plainly:** Resend is still on the sandbox
sender `onboarding@resend.dev`, which delivers **only** to the address owning
the Resend account and silently drops everyone else. Until the club's domain
is verified, **no visiting archer will receive this email.** The feature is
testable and the on-screen confirmation is honest, but the form should not be
announced to other clubs before the domain lands. See HANDOFF §2.

---

## 10. Questions for the club

Not blocking — the schema holds whatever the answers are — but they belong on
the HANDOFF verification list:

1. **How many archers can shoot one half-day?** `public_capacity` has no
   default worth guessing; the admin screen leaves it at 0, which reads as
   "closed", until the board sets it.
2. **Do visiting archers pay, and when?** Out of scope here, but if payment is
   expected on the day, the confirmation email should say so.
3. **What should the confirmation email actually say?** §9 ships a sample.
4. **How long may the club keep a visiting archer's details?** The cascade
   deletes them with the event; the board needs a habit of deleting past
   events, and HANDOFF should say so.

---

## 11. Later cycles

Unchanged order, minus this one:

1. **Carpooling** — rides against an event.
2. **Members-only posts** — a visibility column on `posts` plus a policy.
3. **Self-service email change** — once the domain is verified.
4. **iCal export** — needs a revocable-token design first.
5. **`cacheComponents` migration.**

A registrant-facing cancellation link would need the same revocable-token
design as iCal. If both are wanted, design the token once.

---

## 12. Carried forward

Not introduced here, still open:

- **Email remains the only launch blocker.** Domain verification in three
  places: Resend DNS, Supabase custom SMTP, `CONTACT_SENDER` in Vercel.
- Migration `0010` must be pushed before or with the cycle-5 code deploy.
- No link between `session_date` and its parent event's dates.
- `tests/e2e/gallery.spec.ts` still never deletes its album.
- Cycle 1's functions carry the default `PUBLIC` execute grant.
- `vitest.config.ts`'s `fileParallelism: false` is guarded only by a comment.
