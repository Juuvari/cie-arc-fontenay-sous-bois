# Bulk Session Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a publisher configure many half-days at once — tick the days, tick the settings, apply — while keeping per-day editing and deletion exactly as they are.

**Architecture:** One new server action, `updateSessions`, builds a patch containing only the ticked settings and writes it in a single `UPDATE … IN (…) AND event_id = …`. The screen holds selection as React state and renders a hidden `sessionIds` input per selected day into the bulk form, so form membership does not depend on where the cards sit in the markup.

**Tech Stack:** Next.js 16.2.12 server actions, React 19.2.4 (`useActionState`), Supabase/Postgres with RLS, Tailwind 4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-08-08-bulk-session-settings-design.md`

## Global Constraints

- The club is real. **Never invent a date, a time, a price, a person's name, or a number of people.**
- All user-facing copy is **French**.
- **Access control lives in Postgres and is never re-checked in application code.** No `is_publisher()` call, no role comparison — `app/admin/agenda/permanences-actions.ts` states this at the top of the file and the new action must follow it.
- **Permanences are used for more than the prix général** — the club runs them for range gardening. Nothing may assume a session belongs to the prix général, and **a half-day nobody ticks must be left byte-for-byte alone.**
- Tailwind named tokens only. `--laiton` on `--parchemin-2` is 2.95:1 and must not carry small text; `--sauge` is 4.99:1. No state communicated by colour alone.
- A session is a DATE, not an instant — `formatSessionDate` from `lib/sessions.ts`, never `lib/paris-time.ts`.
- Test commands: `npm test`, `npm run test:e2e`, `npm run lint`, `npm run typecheck`, `npm run build`. **There is no `npm run test:unit`.**
- **This cycle adds no migration.** Nothing in `supabase/` changes, and there is no `db push` at the end of it.

## One deliberate deviation

**Task 3 specifies its end-to-end assertions in prose, not literal code**, as cycles 5 and 6 did for the same reason: in an earlier cycle every plan defect was test scaffolding written from memory of a file rather than from the file — a script name that did not exist, a helper called with the wrong arity, an assertion that would have failed unconditionally. `tests/e2e/fixtures.ts` is the file most likely to be misremembered, so Task 3's first step is to read it and take every helper name from the source. Its two cases are enumerated precisely enough to review against. If that leaves real ambiguity, ask before writing.

---

## File Structure

| File | Responsibility |
|---|---|
| `app/admin/agenda/permanences-actions.ts` | Gains `updateSessions` beside the five existing actions |
| `components/admin/RosterEditor.tsx` | Gains selection state, a per-card checkbox, and the bulk bar |
| `tests/unit/permanences-actions.test.ts` | Extended: the new action's patch building and refusals |
| `tests/unit/roster-editor.test.tsx` | Extended: the checkbox, the hidden inputs, the button's count |
| `tests/e2e/permanences.spec.ts` | Extended: apply-to-many, and the unticked day left alone |

---

## Task 1: The `updateSessions` action

**Files:**
- Modify: `app/admin/agenda/permanences-actions.ts`
- Modify: `tests/unit/permanences-actions.test.ts`

**Interfaces:**
- Consumes: `parseTarget`, `parsePlaces` from `lib/sessions.ts`; `revalidateRoster` and `MAX_GENERATED_SESSIONS`, both already in `permanences-actions.ts`.
- Produces: `async function updateSessions(formData: FormData): Promise<{ error: string | null }>`, reading form fields `eventId`, `slug`, `sessionIds` (repeated), `applyTarget`, `target`, `applyNote`, `note`, `applyPublicRegistration`, `publicRegistration`, `applyPublicCapacity`, `publicCapacity`.

- [ ] **Step 1: Read the file you are extending**

Read `app/admin/agenda/permanences-actions.ts` in full, and `tests/unit/permanences-actions.test.ts` in full. The test file currently mocks `createServerClient` as `async () => ({ rpc })` — only an `rpc` method, because the only action it tests is `deleteRegistration`. You will extend that mock, not replace it.

- [ ] **Step 2: Write the failing tests**

Extend `tests/unit/permanences-actions.test.ts`. Change the existing mock factory to expose `from` as well as `rpc`, and add the builder chain plus a new `describe`:

```ts
// The mutation chain, in the order the action calls it:
//   from('event_sessions').update(patch).in('id', ids).eq('event_id', id).select('id')
// Filters first, `.select()` last — that is the documented order for a
// mutation that returns its rows, and the order the action must use.
const selectFn = vi.fn()
const eqFn = vi.fn(() => ({ select: selectFn }))
const inFn = vi.fn(() => ({ eq: eqFn }))
const updateFn = vi.fn(() => ({ in: inFn }))
const from = vi.fn(() => ({ update: updateFn }))
```

and change the existing `vi.mock('@/lib/supabase/server', …)` factory to `async () => ({ rpc, from })`.

Then add:

```ts
const { updateSessions } = await import('@/app/admin/agenda/permanences-actions')

const EVENT = '22222222-2222-2222-2222-222222222222'
const SESSION_A = '33333333-3333-3333-3333-333333333333'
const SESSION_B = '44444444-4444-4444-4444-444444444444'

/** FormData with repeated sessionIds, as the real form submits them. */
function bulkFormData(
  fields: Record<string, string>,
  sessionIds: string[] = [SESSION_A, SESSION_B],
) {
  const formData = new FormData()
  formData.set('eventId', EVENT)
  formData.set('slug', 'prix-general')
  for (const id of sessionIds) formData.append('sessionIds', id)
  for (const [key, value] of Object.entries(fields)) formData.set(key, value)
  return formData
}

describe('updateSessions', () => {
  beforeEach(() => {
    selectFn.mockReset()
    eqFn.mockClear()
    inFn.mockClear()
    updateFn.mockClear()
    from.mockClear()
    revalidatePath.mockClear()
    // Default: the update matched both rows.
    selectFn.mockResolvedValue({ data: [{ id: SESSION_A }, { id: SESSION_B }], error: null })
  })

  it('refuses when no half-day is ticked, before touching the database', async () => {
    const result = await updateSessions(bulkFormData({ applyTarget: 'on', target: '2' }, []))
    expect(result).toEqual({ error: 'Cochez au moins une demi-journée.' })
    expect(from).not.toHaveBeenCalled()
  })

  it('refuses when no setting is ticked, before touching the database', async () => {
    const result = await updateSessions(bulkFormData({ target: '2', note: 'x' }))
    expect(result).toEqual({ error: 'Cochez au moins un réglage à appliquer.' })
    expect(from).not.toHaveBeenCalled()
  })

  it('writes ONLY the ticked setting — the others are absent from the patch', async () => {
    // The assertion the whole feature rests on. `note`, `public_registration`
    // and `public_capacity` must not appear at all: present-with-a-default
    // would silently blank a note on every ticked day.
    await updateSessions(
      bulkFormData({ applyPublicCapacity: 'on', publicCapacity: '12', target: '9', note: 'x' }),
    )
    expect(updateFn).toHaveBeenCalledTimes(1)
    expect(updateFn).toHaveBeenCalledWith({ public_capacity: 12 })
  })

  it('writes every ticked setting when all four are ticked', async () => {
    await updateSessions(
      bulkFormData({
        applyTarget: 'on',
        target: '2',
        applyNote: 'on',
        note: '  accueil au pas de tir  ',
        applyPublicRegistration: 'on',
        publicRegistration: 'on',
        applyPublicCapacity: 'on',
        publicCapacity: '12',
      }),
    )
    expect(updateFn).toHaveBeenCalledWith({
      target: 2,
      note: 'accueil au pas de tir',
      public_registration: true,
      public_capacity: 12,
    })
  })

  it('closes every ticked half-day when the apply box is ticked and the value is not', async () => {
    // The case the per-setting checkboxes exist for: without them an
    // unticked box is ambiguous between "close them" and "don't touch".
    await updateSessions(bulkFormData({ applyPublicRegistration: 'on' }))
    expect(updateFn).toHaveBeenCalledWith({ public_registration: false })
  })

  it('scopes the write to the ticked ids AND to this event', async () => {
    await updateSessions(bulkFormData({ applyTarget: 'on', target: '2' }))
    expect(inFn).toHaveBeenCalledWith('id', [SESSION_A, SESSION_B])
    expect(eqFn).toHaveBeenCalledWith('event_id', EVENT)
  })

  it('reports when the update matched no rows rather than claiming success', async () => {
    // An UPDATE matching nothing succeeds with no error — a non-publisher,
    // whom RLS silently gives zero rows, or ids from another event. Cycle 6
    // shipped a cancel button with exactly this shape and it appeared to
    // work while doing nothing.
    selectFn.mockResolvedValue({ data: [], error: null })
    const result = await updateSessions(bulkFormData({ applyTarget: 'on', target: '2' }))
    expect(result).toEqual({ error: 'Aucune demi-journée modifiée.' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('keeps parseTarget and parsePlaces asymmetric through the bulk path', async () => {
    // A blank "personnes" means "I did not answer" → 1. A blank "places"
    // means "no public places" → 0. Defaulting places to 1 would open a
    // half-day to the public by accident.
    await updateSessions(bulkFormData({ applyTarget: 'on', target: '' }))
    expect(updateFn).toHaveBeenCalledWith({ target: 1 })

    updateFn.mockClear()
    await updateSessions(bulkFormData({ applyPublicCapacity: 'on', publicCapacity: '' }))
    expect(updateFn).toHaveBeenCalledWith({ public_capacity: 0 })
  })

  it('refuses a negative number of people', async () => {
    const result = await updateSessions(bulkFormData({ applyTarget: 'on', target: '-1' }))
    expect(result).toEqual({ error: 'Le nombre de personnes doit être un entier positif.' })
    expect(from).not.toHaveBeenCalled()
  })

  it('refuses a negative number of places', async () => {
    const result = await updateSessions(
      bulkFormData({ applyPublicCapacity: 'on', publicCapacity: '-1' }),
    )
    expect(result).toEqual({ error: 'Le nombre de places doit être un entier positif.' })
    expect(from).not.toHaveBeenCalled()
  })

  it('revalidates both the admin screen and the public page on success', async () => {
    await updateSessions(bulkFormData({ applyTarget: 'on', target: '2' }))
    expect(revalidatePath).toHaveBeenCalledWith(`/admin/agenda/${EVENT}/permanences`)
    expect(revalidatePath).toHaveBeenCalledWith('/agenda/prix-general')
  })
})
```

- [ ] **Step 3: Run them to verify they fail**

Run: `npm test -- tests/unit/permanences-actions.test.ts`
Expected: FAIL — `updateSessions` is not exported.

- [ ] **Step 4: Write the action**

Append to `app/admin/agenda/permanences-actions.ts`:

```ts
/**
 * Apply one set of settings to many half-days at once.
 *
 * Thirty half-days for the prix général meant thirty saves. This is one
 * round trip.
 *
 * Only the settings whose `appliquer` box is ticked become columns in the
 * patch. An unticked setting is not written as a default — it never appears
 * in the UPDATE at all, so a half-day the publisher tuned by hand keeps its
 * note and its numbers.
 *
 * No is_publisher() check, as everywhere else in this file: the write policy
 * on event_sessions is the gate.
 */
export async function updateSessions(formData: FormData) {
  const supabase = await createServerClient()

  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  const sessionIds = formData
    .getAll('sessionIds')
    .map((value) => String(value))
    .filter(Boolean)

  if (!eventId) return { error: 'Événement inconnu.' }
  if (sessionIds.length === 0) return { error: 'Cochez au moins une demi-journée.' }

  // The screen cannot produce more ids than the event has half-days; a
  // hand-crafted request can. Same bound and same reasoning as
  // generateRoster's.
  if (sessionIds.length > MAX_GENERATED_SESSIONS) {
    return { error: 'Trop de demi-journées sélectionnées.' }
  }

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
    // Ticked `appliquer` with the box itself unticked closes every selected
    // half-day. That is deliberate, and it is why each setting carries its
    // own checkbox: otherwise an unticked box cannot be told apart from
    // "leave this alone". Closing does not delete registrations — cycle 6
    // keeps them visible under "fermée, mais N inscription(s) subsiste(nt)".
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
    .in('id', sessionIds)
    // A publisher may edit any session, so without this a crafted request
    // could reach half-days belonging to another event. Not a privilege
    // escalation — the caller is already a publisher — but an action's
    // blast radius should match the screen it came from.
    .eq('event_id', eventId)
    .select('id')

  if (error) {
    console.error('updateSessions failed:', error.code)
    return { error: 'Modification impossible.' }
  }

  // An UPDATE that matches nothing succeeds with no error. Reporting that
  // as success is how cycle 6 nearly shipped a cancellation button that
  // appeared to work and did nothing.
  if ((data ?? []).length === 0) {
    return { error: 'Aucune demi-journée modifiée.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}
```

- [ ] **Step 5: Run the tests**

Run: `npm test -- tests/unit/permanences-actions.test.ts`
Expected: PASS, including the pre-existing `deleteRegistration` cases.

- [ ] **Step 6: Mutation check — the event scope**

Delete the `.eq('event_id', eventId)` line.
Run: `npm test -- tests/unit/permanences-actions.test.ts`
Expected: `scopes the write to the ticked ids AND to this event` FAILS.

Restore it and confirm green. **Record which test actually went red** — six cycles running, the prediction has been the unreliable part while the check itself was sound.

- [ ] **Step 7: Mutation check — the apply flag**

Change the note branch to write unconditionally:

```ts
patch.note = String(formData.get('note') ?? '').trim()
```

(that is, remove its `if (formData.get('applyNote') === 'on')` guard).

Run: `npm test -- tests/unit/permanences-actions.test.ts`
Expected: `writes ONLY the ticked setting` FAILS.

Restore, confirm green, and verify with `git diff` that neither mutation remains.

- [ ] **Step 8: Verify the gate**

Run: `npm test && npm run lint && npm run typecheck && npm run build`
Expected: all pass.

- [ ] **Step 9: Commit**

```bash
git add app/admin/agenda/permanences-actions.ts tests/unit/permanences-actions.test.ts
git commit -m "feat: apply one set of settings to many half-days at once"
```

---

## Task 2: Selection and the bulk bar

**Files:**
- Modify: `components/admin/RosterEditor.tsx`
- Modify: `tests/unit/roster-editor.test.tsx`

**Interfaces:**
- Consumes: `updateSessions` from Task 1; `formatSessionDate` and `SLOT_LABELS` from `lib/sessions.ts`; `RosterSession` from `lib/rosters.ts`.
- Produces: nothing later tasks import.

- [ ] **Step 1: Read the component you are extending**

Read `components/admin/RosterEditor.tsx` in full. Note its shape: it is `'use client'`, and each per-row form lives in its own subcomponent (`RemoveMemberForm`, `SessionCard`) because a hook cannot be called inside `.map()`. Follow that structure; do not introduce a second style.

Read `tests/unit/roster-editor.test.tsx` too — it counts occurrences of hidden field names across forms rather than merely asserting presence, because a `toContain` stays green while any one of several forms keeps the field. Match that style.

- [ ] **Step 2: Write the failing component tests**

Extend `tests/unit/roster-editor.test.tsx`:

```tsx
  it('gives every half-day a checkbox whose accessible name carries its date', () => {
    // A 30-session page otherwise hands a screen-reader user thirty
    // controls all called "Sélectionner". This project has shipped that
    // exact defect twice — Permanences.tsx in cycle 5, the registration
    // forms in cycle 6 — each fixed with a comment saying why.
    const html = render([
      session({ id: SESSION_ONE, sessionDate: '2026-05-16', slot: 'matin' }),
      session({ id: SESSION_TWO, sessionDate: '2026-05-17', slot: 'apres_midi' }),
    ])
    expect(html).toContain('Sélectionner samedi 16 mai 2026, Matin')
    expect(html).toContain('Sélectionner dimanche 17 mai 2026, Après-midi')
  })

  it('ticks every half-day by default, one hidden id per session', () => {
    const html = render([session({ id: SESSION_ONE }), session({ id: SESSION_TWO })])
    expect(occurrences(html, 'name="sessionIds"')).toBe(2)
    expect(html).toContain(`value="${SESSION_ONE}"`)
    expect(html).toContain(`value="${SESSION_TWO}"`)
  })

  it('counts the ticked half-days on the apply button', () => {
    const html = render([session({ id: SESSION_ONE }), session({ id: SESSION_TWO })])
    // With thirty cards a selection cannot be seen at a glance, and a bulk
    // write that touches more than intended is this feature's whole risk.
    expect(html).toContain('2 demi-journées')
  })

  it('carries an appliquer checkbox for each of the four settings', () => {
    const html = render([session()])
    for (const field of [
      'applyTarget',
      'applyNote',
      'applyPublicRegistration',
      'applyPublicCapacity',
    ]) {
      expect(html).toContain(`name="${field}"`)
    }
  })

  it('warns in the bulk bar that opening to the public publishes the note', () => {
    const html = render([session()])
    expect(occurrences(html, 'visible par tout le monde')).toBeGreaterThan(1)
  })

  it('renders no bulk bar when the event has no half-day', () => {
    // Nothing to apply to, and an empty selection would only produce
    // "Cochez au moins une demi-journée."
    const html = render([])
    expect(html).not.toContain('name="applyTarget"')
  })
```

Add `SESSION_ONE`/`SESSION_TWO` uuid constants and an `occurrences(html, needle)` helper if the file does not already have them — read it first and reuse what is there.

- [ ] **Step 3: Run them to verify they fail**

Run: `npm test -- tests/unit/roster-editor.test.tsx`
Expected: FAIL — no checkbox, no hidden inputs, no bulk bar.

- [ ] **Step 4: Hold selection as excluded ids, not selected ids**

In `RosterEditor`, add:

```tsx
  // Excluded rather than selected, deliberately. A useState initialiser
  // runs once, so a "selected" set seeded from the first render would not
  // include half-days created by a later generation — they would appear
  // unticked with no way to know why. Storing the exclusions means anything
  // new is ticked by default, which is what a publisher expects after
  // generating a fresh range.
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set())

  const selectedIds = sessions.map((s) => s.id).filter((id) => !excluded.has(id))

  const toggle = (id: string) =>
    setExcluded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
```

Import `useState` alongside the existing `useActionState`.

- [ ] **Step 5: Write the bulk bar**

Add `updateSessions` to the existing import from `@/app/admin/agenda/permanences-actions` at the top of the file — the other five actions are already imported there.

Then add a `BulkSettingsForm` subcomponent above `RosterEditor` (its own component, because it needs its own `useActionState`; `FormState` is already declared in this file and is the right type to reuse):

```tsx
function BulkSettingsForm({
  eventId,
  eventSlug,
  selectedIds,
}: {
  eventId: string
  eventSlug: string
  selectedIds: string[]
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => (await updateSessions(formData)) ?? {},
    {},
  )

  return (
    <section className="mb-8 rounded-sm bg-parchemin-2 p-4">
      <h2 className="mb-2 text-xl">Configurer plusieurs demi-journées</h2>
      <p className="mb-4 text-secondaire">
        Cochez les réglages à appliquer, puis les demi-journées concernées ci-dessous.
        Un réglage non coché n’est pas modifié.
      </p>

      <form action={formAction} className="flex flex-col gap-3">
        <input type="hidden" name="eventId" value={eventId} />
        <input type="hidden" name="slug" value={eventSlug} />
        {/* One hidden input per ticked half-day. Selection lives in React
            state rather than in the DOM, so the cards do not have to sit
            inside this form. */}
        {selectedIds.map((id) => (
          <input key={id} type="hidden" name="sessionIds" value={id} />
        ))}

        <div className="flex flex-wrap items-end gap-4">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="applyTarget" />
            <span className="label-caps text-foret">Personnes</span>
            <input type="number" name="target" min={0} className="w-20 rounded-sm border p-2" />
          </label>

          <label className="flex flex-1 items-center gap-2">
            <input type="checkbox" name="applyNote" />
            <span className="label-caps text-foret">Note</span>
            <input type="text" name="note" className="w-full rounded-sm border p-2" />
          </label>

          <label className="flex items-center gap-2">
            <input type="checkbox" name="applyPublicRegistration" />
            <span className="label-caps text-foret">Ouvert au public</span>
            <input type="checkbox" name="publicRegistration" />
          </label>

          <label className="flex items-center gap-2">
            <input type="checkbox" name="applyPublicCapacity" />
            <span className="label-caps text-foret">Places</span>
            <input
              type="number"
              name="publicCapacity"
              min={0}
              className="w-20 rounded-sm border p-2"
            />
          </label>
        </div>

        <p className="text-secondaire">
          Ouvrir au public rend la note de ces demi-journées visible par tout le monde.
          Cocher « appliquer » sans cocher « ouvert au public » ferme les demi-journées
          sélectionnées.
        </p>

        <button
          type="submit"
          disabled={pending || selectedIds.length === 0}
          className="label-caps inline-block self-start rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60"
        >
          {pending
            ? 'Application…'
            : `Appliquer aux ${selectedIds.length} demi-journée${selectedIds.length > 1 ? 's' : ''} cochée${selectedIds.length > 1 ? 's' : ''}`}
        </button>

        {state.error && (
          <p role="alert" className="text-sm text-alerte">
            {state.error}
          </p>
        )}
      </form>
    </section>
  )
}
```

- [ ] **Step 6: Add the per-card checkbox**

`SessionCard` gains two props, `checked: boolean` and `onToggle: () => void`, and renders at the top of its `<li>`, before the date paragraph:

```tsx
      <label className="mb-2 flex items-center gap-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          aria-label={`Sélectionner ${formatSessionDate(session.sessionDate)}, ${SLOT_LABELS[session.slot]}`}
        />
        <span className="label-caps text-foret">Sélectionner</span>
      </label>
```

In `RosterEditor`'s `.map()`, pass `checked={!excluded.has(session.id)}` and `onToggle={() => toggle(session.id)}`.

- [ ] **Step 7: Add the select-all controls and render the bar**

In `RosterEditor`, above the `<ul>` and only when `sessions.length > 0`:

```tsx
      <BulkSettingsForm eventId={eventId} eventSlug={eventSlug} selectedIds={selectedIds} />

      <div className="mb-4 flex gap-4">
        <button
          type="button"
          onClick={() => setExcluded(new Set())}
          className="label-caps text-foret underline"
        >
          Tout cocher
        </button>
        <button
          type="button"
          onClick={() => setExcluded(new Set(sessions.map((s) => s.id)))}
          className="label-caps text-foret underline"
        >
          Tout décocher
        </button>
      </div>
```

- [ ] **Step 8: Run the component tests**

Run: `npm test -- tests/unit/roster-editor.test.tsx`
Expected: PASS.

- [ ] **Step 9: Verify the gate, then check it by hand**

Run: `npm test && npm run lint && npm run typecheck && npm run build`
Expected: all pass.

Then, signed in as a publisher on an event with several half-days: untick one, tick only « Places », set a number, apply. **Confirm the unticked half-day kept its old places value and the others took the new one.** Then press *Tout décocher* and confirm the button reads `Appliquer aux 0 demi-journées cochées` and is disabled.

Report exactly what you saw. If you cannot reach a signed-in publisher session, say so plainly rather than reporting the step as done — three implementers on the previous cycle did exactly that and it was right each time.

- [ ] **Step 10: Commit**

```bash
git add components/admin/RosterEditor.tsx tests/unit/roster-editor.test.tsx
git commit -m "feat: tick half-days and settings to configure many at once"
```

---

## Task 3: End to end

**Files:**
- Modify: `tests/e2e/permanences.spec.ts`

**Interfaces:**
- Consumes: everything from Tasks 1 and 2.

- [ ] **Step 1: Read the spec file you are extending**

Read `tests/e2e/permanences.spec.ts` in full, and `tests/e2e/fixtures.ts` in full. Take every helper name, arity and pattern from those files rather than from this plan — in an earlier cycle every plan defect was test scaffolding written from memory of a file rather than from the file.

Note what already exists so you do not duplicate it: this spec already covers a publisher managing a roster, and a non-publisher being refused.

- [ ] **Step 2: Write the two cases**

Add one test to that file, seeding an event with **four** half-days, signed in as a publisher on `/admin/agenda/<id>/permanences`:

1. **Apply to many.** Tick « appliquer » beside `Places`, enter a number, tick « appliquer » beside `Ouvert au public` and tick the box itself, press the apply button. Reload, and assert **all four** half-days show the new places value and are open.
2. **The unticked one is left alone.** Untick exactly one half-day's checkbox. Tick only « appliquer » beside `Personnes` and enter a different number. Apply, reload, and assert **the unticked half-day kept its previous personnes value** while the other three took the new one.

Case 2 is the point of the checkboxes; case 1 alone would pass on a version that ignores the selection entirely.

Every seeded string carries a unique stamp, as the file already does. Extend the existing `afterAll` if you add fixtures, or add one — `tests/e2e/gallery.spec.ts` still never deletes its album, which is why that suite fails on a second run; do not add a second instance of that debt.

- [ ] **Step 3: Run it**

Run: `npx supabase db reset && npm run test:e2e -- permanences`
Expected: PASS.

- [ ] **Step 4: Prove the teardown**

Run: `npm run test:e2e -- permanences` again, **without** a reset.
Expected: PASS. A failure means the teardown is incomplete — fix it rather than reporting green after a reset.

- [ ] **Step 5: Mutation check — the selection**

In `app/admin/agenda/permanences-actions.ts`, make `updateSessions` ignore the selection by removing the `.in('id', sessionIds)` filter.

Run: `npm run test:e2e -- permanences`
Expected: case 2's "the unticked half-day kept its previous value" assertion FAILS.

**Record which assertion actually went red.** If nothing fails, case 2 is theatre and you must say so plainly rather than restoring and moving on. Restore, and verify with `git diff` that nothing remains.

- [ ] **Step 6: Full suite**

Run: `npx supabase db reset && npm test && npm run test:e2e && npm run lint && npm run typecheck && npm run build`
Expected: all pass. Report the unit and e2e counts.

**Note on ordering:** run `npm test` before `npm run test:e2e` exactly as written. The RLS suite's own fixtures used to break `agenda.spec.ts`'s homepage test in that order, which was fixed at the end of cycle 6 — if anything in `agenda.spec.ts` fails here, do not write it off as pre-existing. Reproduce it against a clean database first, and report what you find.

- [ ] **Step 7: Commit**

```bash
git add tests/e2e/permanences.spec.ts
git commit -m "test: cover bulk half-day configuration end to end"
```

---

## After the plan

One documentation commit before finishing the branch:

- `.superpowers/PROJECT-CONTEXT.md` — a §14 for cycle 7, following §13's shape.

**No HANDOFF change is needed and no migration ships**, so there is no `db push` at the end of this cycle. Say so explicitly in the commit rather than leaving the reader to infer it.
