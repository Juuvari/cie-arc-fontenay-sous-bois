# Configurer plusieurs demi-journées à la fois

**Date:** 2026-08-08
**Cycle:** 7 — a single small improvement, not a feature cycle
**Builds on:** cycle 5's permanences and cycle 6's external registration

---

## 1. What this is

The permanences screen configures one half-day at a time. The prix général has
roughly 25–30 of them, and opening them to the public means setting `Ouvert au
public` and `Places` on each card and pressing Enregistrer — thirty times.

This adds a selection and a bulk bar: tick the half-days, tick the settings,
apply once. Per-day editing and deletion stay exactly as they are, because a
single day's arrangements really do change.

**The club is real. Never invent a date, a time, a price, a person's name or a
number of people.**

### The constraint that still outranks the feature

Permanences are used for more than the prix général — the club runs them for
range gardening and will for other things. Nothing here may assume a session
belongs to the prix général, and a session nobody selects must be left byte-for
-byte alone.

---

## 2. Scope

**In:**

- A checkbox on each half-day card, all ticked by default, with
  *tout cocher* / *tout décocher*
- A bulk bar carrying the same four settings a card carries — personnes, note,
  ouvert au public, places — each with its own *appliquer* checkbox
- One new server action, `updateSessions`, writing only ticked settings to only
  ticked days

**Out, deliberately:**

- **Extending the generator** to also take `ouvert au public` and `places`.
  It would make a fresh generation come out fully configured, but then two code
  paths write the same four columns and they drift. Generate, then apply once.
- **Bulk delete.** Deleting a half-day destroys its member signups *and* any
  visiting archers' registrations. That is a per-day decision with a
  confirmation naming what it takes; a checkbox column next to a bulk delete is
  how a board member erases six weeks of roster by miscounting.
- **Bulk member or registrant management.** Different screens, different
  audiences, no shared pain.
- **Any change to the public side.** No migration, no new function, no change
  to what a visitor or an ordinary member sees.

---

## 3. The action

`updateSessions` joins the five actions already in
`app/admin/agenda/permanences-actions.ts` and follows their shape: no
`is_publisher()` check, because the write policy on `event_sessions` is the
gate and a non-publisher's update affects no rows.

```ts
export async function updateSessions(formData: FormData) {
  const supabase = await createServerClient()

  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  const sessionIds = formData.getAll('sessionIds').map(String).filter(Boolean)

  if (!eventId) return { error: 'Événement inconnu.' }
  if (sessionIds.length === 0) {
    return { error: 'Cochez au moins une demi-journée.' }
  }
  // The screen cannot produce more ids than the event has sessions; a
  // crafted request can. Same reasoning as generateRoster's own bound.
  if (sessionIds.length > MAX_GENERATED_SESSIONS) {
    return { error: 'Trop de demi-journées sélectionnées.' }
  }

  // Only ticked settings become columns. An unticked field is not written
  // as a default — it never appears in the UPDATE at all.
  const patch: Record<string, unknown> = {}

  if (formData.get('applyTarget') === 'on') {
    const target = parseTarget(formData.get('target'))
    if (!Number.isInteger(target) || target < 0) {
      return { error: 'Le nombre de personnes doit être un entier positif.' }
    }
    patch.target = target
  }

  if (formData.get('applyNote') === 'on') {
    patch.note = String(formData.get('note') ?? '').trim()
  }

  if (formData.get('applyPublicRegistration') === 'on') {
    patch.public_registration = formData.get('publicRegistration') === 'on'
  }

  if (formData.get('applyPublicCapacity') === 'on') {
    const places = parsePlaces(formData.get('publicCapacity'))
    if (!Number.isInteger(places) || places < 0) {
      return { error: 'Le nombre de places doit être un entier positif.' }
    }
    patch.public_capacity = places
  }

  if (Object.keys(patch).length === 0) {
    return { error: 'Cochez au moins un réglage à appliquer.' }
  }

  const { data, error } = await supabase
    .from('event_sessions')
    .update(patch)
    .select('id')
    // .eq('event_id') is deliberate. A publisher may edit any session, so
    // without it a crafted request could reach half-days belonging to
    // another event. Not a privilege escalation — the caller is already a
    // publisher — but an action's blast radius should match the screen it
    // came from.
    .in('id', sessionIds)
    .eq('event_id', eventId)

  if (error) {
    console.error('updateSessions failed:', error.code)
    return { error: 'Modification impossible.' }
  }

  // `.select('id')` above is not decoration. An UPDATE that matches no rows
  // — a non-publisher, whom RLS silently gives zero rows, or ids from
  // another event — succeeds with no error. Reporting that as success is
  // the same failure cycle 6 hit with a cancellation button that appeared
  // to work and did nothing. Say what happened.
  if ((data ?? []).length === 0) {
    return { error: 'Aucune demi-journée modifiée.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}
```

**One round trip for thirty half-days**, not thirty.

**Ticking `appliquer` beside `Ouvert au public` while leaving the box itself
unticked closes every selected half-day.** That is the capability the
per-setting checkboxes exist for: without them, an unticked box is ambiguous
between "close them" and "don't touch". Closing a half-day does not delete its
registrations — cycle 6 made those stay visible to the board and to members
under « Cette demi-journée est fermée, mais N inscription(s) subsiste(nt). »

`parseTarget` and `parsePlaces` are cycle 5 and 6's existing helpers and keep
their asymmetry: a blank `personnes` means 1 ("I did not answer"), a blank
`places` means 0 ("no public places"), because a blank defaulting to 1 would
open a session to the public by accident.

---

## 4. The screen

`components/admin/RosterEditor.tsx` is already a client component. Selection
lives there as React state, not in the DOM: the bulk bar renders a hidden
`sessionIds` input per selected day, so form membership does not depend on
where the cards sit in the markup and the cards stay where they are.

**Every card's checkbox carries its date in its accessible name** —
`Sélectionner samedi 16 mai 2026, Matin`. Thirty controls all called
"Sélectionner" is unusable with a screen reader, and this project has shipped
that exact defect twice: `Permanences.tsx` in cycle 5 and the registration
forms in cycle 6, each fixed with a comment explaining why. It is a
requirement here, not a nicety.

**The button counts what it will hit** — *Appliquer aux 12 demi-journées
cochées*. With thirty cards a selection cannot be seen at a glance, and a bulk
write that touches more than intended is the failure this feature risks.

The bar repeats the warning the per-card checkbox already carries: opening a
half-day to the public makes its note world-readable.

Everything else on the screen is untouched — the generator, per-day editing,
per-day deletion, the member roster and the registrant list.

---

## 5. Testing

### Unit — the action

Following `tests/unit/permanences-actions.test.ts`'s mocked-client pattern:

1. An unticked setting is **absent from the patch object entirely**, not
   written as a default. This is the assertion the whole feature rests on.
2. A ticked setting is present with the parsed value.
3. No half-days selected → « Cochez au moins une demi-journée. »
4. No settings ticked → « Cochez au moins un réglage à appliquer. »
5. The query carries both `.in('id', …)` and `.eq('event_id', …)`.
6. `parseTarget`/`parsePlaces` asymmetry holds through the bulk path: a blank
   `personnes` yields 1, a blank `places` yields 0.
7. An update matching **no rows** returns « Aucune demi-journée modifiée. »
   rather than success. Mock the client to resolve with an empty array.
8. Ticking `applyPublicRegistration` with `publicRegistration` unticked writes
   `public_registration: false` — the close-them-all case.

### Component

- One checkbox per card, with **distinct** accessible names naming each date.
- The hidden `sessionIds` inputs match the selection exactly.
- *tout décocher* empties them; *tout cocher* restores all.
- The button's count follows the selection.

### End to end

The payoff, and the guard:

1. Generate four half-days, tick all, set places and open to the public, apply
   once — all four show the new values.
2. **Untick one**, change only `personnes`, apply — the unticked day keeps its
   old value and the other three take the new one.

Step 2 is the point of the checkboxes; step 1 alone would pass on a version
that ignores the selection entirely.

`afterAll` deletes the event it creates, as cycles 5 and 6 do.

### Mutation checks, named in the plan

- Drop `.eq('event_id', …)` → a test asserting a half-day on a *different*
  event is untouched must go red.
- Drop one apply-flag guard so that setting is always written → the "left
  alone" assertion must go red.

Record which test **actually** goes red. Six cycles running, the prediction has
been the unreliable part while the check itself was sound.

---

## 6. What this does not touch

No migration. No new database function. No change to `list_event_sessions`,
`list_public_sessions` or `list_session_registrations`. Nothing a visitor or an
ordinary member sees changes. **This cycle adds no outstanding `db push`.**

---

## 7. Later cycles

Unchanged:

1. **Carpooling** — rides against an event.
2. **Members-only posts** — a visibility column on `posts` plus a policy.
3. **Self-service email change** — once the domain is verified.
4. **iCal export** — needs a revocable-token design first.
5. **`cacheComponents` migration.**

---

## 8. Carried forward

- **Email remains the only launch blocker.** Until the club's domain is
  verified, members cannot be onboarded and visiting archers receive no
  confirmation.
- Retention is a manual board habit: deleting past events cascades the
  registrations away.
- The registration rate limit is 5/hour per IP; archers registering together
  from one venue share a bucket. Worth raising with the board.
- `tests/rls/events.test.ts` leaves one event behind;
  `tests/e2e/gallery.spec.ts` never deletes its album.
- Cycle 1's functions carry the default `PUBLIC` execute grant.
