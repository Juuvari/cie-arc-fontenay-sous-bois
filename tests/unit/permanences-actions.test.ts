import { describe, it, expect, vi, beforeEach } from 'vitest'

const revalidatePath = vi.fn()
vi.mock('next/cache', () => ({ revalidatePath }))

const rpc = vi.fn()

// A single self-returning builder rather than a five-link chain of
// differently-shaped objects. `.update(patch).in(...).eq(...)` and
// `.update(patch).eq(...).in(...)` produce the identical PATCH — PostgREST
// filters commute — so the mock must accept either order too. A chain that
// only exposes the next real method (the shape the brief originally used)
// makes ordering load-bearing for the *mock*, not for the code: deleting a
// filter throws a TypeError deep in an unrelated assertion instead of
// failing the one assertion that actually names that filter. `select` is
// the terminal call and is the only one with a resolved value.
const chain = {
  update: vi.fn(() => chain),
  in: vi.fn(() => chain),
  eq: vi.fn(() => chain),
  select: vi.fn(),
}
const from = vi.fn(() => chain)

vi.mock('@/lib/supabase/server', () => ({
  createServerClient: vi.fn(async () => ({ rpc, from })),
}))

const { deleteRegistration, updateSessions } = await import(
  '@/app/admin/agenda/permanences-actions'
)

function formDataFor(fields: Record<string, string>) {
  const formData = new FormData()
  for (const [key, value] of Object.entries(fields)) formData.set(key, value)
  return formData
}

const good = {
  registrationId: '11111111-1111-1111-1111-111111111111',
  eventId: '22222222-2222-2222-2222-222222222222',
  slug: 'prix-general',
}

describe('deleteRegistration', () => {
  beforeEach(() => {
    rpc.mockReset()
    revalidatePath.mockClear()
  })

  it('rejects a missing registration id before calling the database', async () => {
    const result = await deleteRegistration(formDataFor({ ...good, registrationId: '' }))
    expect(result).toEqual({ error: 'Inscription inconnue.' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('calls cancel_registration with exactly the one argument it needs', async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    await deleteRegistration(formDataFor(good))
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('cancel_registration', {
      p_registration_id: good.registrationId,
    })
  })

  it('revalidates the roster and returns no error when the RPC reports success', async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    const result = await deleteRegistration(formDataFor(good))
    expect(result).toEqual({ error: null })
    expect(revalidatePath).toHaveBeenCalledWith(`/admin/agenda/${good.eventId}/permanences`)
    expect(revalidatePath).toHaveBeenCalledWith(`/agenda/${good.slug}`)
  })

  it('reports a generic failure and revalidates nothing when the RPC returns false', async () => {
    // false means either "not a publisher" or "no such row" — cancel_registration
    // makes the two deliberately indistinguishable so a non-publisher's
    // probe can't learn which. This is the security-relevant branch: it
    // must fail the same way a real error would, not silently succeed.
    rpc.mockResolvedValue({ data: false, error: null })
    const result = await deleteRegistration(formDataFor(good))
    expect(result).toEqual({ error: 'Suppression impossible.' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('reports a generic failure and revalidates nothing when the RPC itself errors', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } })
    const result = await deleteRegistration(formDataFor(good))
    expect(result).toEqual({ error: 'Suppression impossible.' })
    expect(revalidatePath).not.toHaveBeenCalled()
    errorSpy.mockRestore()
  })
})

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
    chain.select.mockReset()
    chain.eq.mockClear()
    chain.in.mockClear()
    chain.update.mockClear()
    from.mockClear()
    revalidatePath.mockClear()
    // Default: the update matched both rows.
    chain.select.mockResolvedValue({ data: [{ id: SESSION_A }, { id: SESSION_B }], error: null })
  })

  it('refuses when no event id is present, before touching the database', async () => {
    const formData = bulkFormData({ applyTarget: 'on', target: '2' })
    formData.set('eventId', '')
    const result = await updateSessions(formData)
    expect(result).toEqual({ error: 'Événement inconnu.' })
    expect(from).not.toHaveBeenCalled()
  })

  it('refuses when no half-day is ticked, before touching the database', async () => {
    const result = await updateSessions(bulkFormData({ applyTarget: 'on', target: '2' }, []))
    expect(result).toEqual({ error: 'Cochez au moins une demi-journée.' })
    expect(from).not.toHaveBeenCalled()
  })

  it('refuses more session ids than a bulk apply could legitimately carry', async () => {
    // A hand-crafted request, not the screen: the screen never selects more
    // than the event's own half-days. 201 ids is one past
    // MAX_BULK_UPDATE_SESSIONS (200) — a fresh bound for this action, not
    // the 5000 that guards generateRoster's date-range expansion.
    const tooMany = Array.from({ length: 201 }, (_, i) => `session-${i}`)
    const result = await updateSessions(
      bulkFormData({ applyTarget: 'on', target: '2' }, tooMany),
    )
    expect(result).toEqual({ error: 'Trop de demi-journées sélectionnées.' })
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
    expect(chain.update).toHaveBeenCalledTimes(1)
    expect(chain.update).toHaveBeenCalledWith({ public_capacity: 12 })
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
    expect(chain.update).toHaveBeenCalledWith({
      target: 2,
      note: 'accueil au pas de tir',
      public_registration: true,
      public_capacity: 12,
    })
  })

  it('writes an empty note across every ticked half-day when applyNote is ticked and the field is blank', async () => {
    // Deliberately NOT refused: blanking notes across many days is a
    // capability the spec wants, the same reasoning that gives every
    // setting its own checkbox instead of "blank means leave alone". The
    // guard against the *unintentional* case (a note field nobody typed
    // into) lives client-side, as a confirm() in RosterEditor.tsx — this
    // action's job is only to do exactly what it's told once the write
    // reaches it.
    await updateSessions(bulkFormData({ applyNote: 'on', note: '' }))
    expect(chain.update).toHaveBeenCalledWith({ note: '' })
  })

  it('refuses a note longer than BULK_NOTE_MAX_LENGTH', async () => {
    // maxLength on the <input> is a DOM constraint a crafted request
    // ignores outright — the column is unbounded `text`, and this path
    // multiplies whatever it receives across up to MAX_BULK_UPDATE_SESSIONS
    // rows. The server must refuse independently of the client.
    const tooLong = 'x'.repeat(501)
    const result = await updateSessions(bulkFormData({ applyNote: 'on', note: tooLong }))
    expect(result).toEqual({ error: 'La note dépasse 500 caractères.' })
    expect(chain.update).not.toHaveBeenCalled()
  })

  it('accepts a note exactly at BULK_NOTE_MAX_LENGTH', async () => {
    const atLimit = 'x'.repeat(500)
    await updateSessions(bulkFormData({ applyNote: 'on', note: atLimit }))
    expect(chain.update).toHaveBeenCalledWith({ note: atLimit })
  })

  it('closes every ticked half-day when the apply box is ticked and the value is not', async () => {
    // The case the per-setting checkboxes exist for: without them an
    // unticked box is ambiguous between "close them" and "don't touch".
    await updateSessions(bulkFormData({ applyPublicRegistration: 'on' }))
    expect(chain.update).toHaveBeenCalledWith({ public_registration: false })
  })

  it('scopes the write to the ticked ids AND to this event', async () => {
    await updateSessions(bulkFormData({ applyTarget: 'on', target: '2' }))
    expect(from).toHaveBeenCalledWith('event_sessions')
    expect(chain.in).toHaveBeenCalledWith('id', [SESSION_A, SESSION_B])
    expect(chain.eq).toHaveBeenCalledWith('event_id', EVENT)
  })

  it('reports when the update matched no rows rather than claiming success', async () => {
    // An UPDATE matching nothing succeeds with no error — a non-publisher,
    // whom RLS silently gives zero rows, or ids from another event. Cycle 6
    // shipped a cancel button with exactly this shape and it appeared to
    // work while doing nothing.
    chain.select.mockResolvedValue({ data: [], error: null })
    const result = await updateSessions(bulkFormData({ applyTarget: 'on', target: '2' }))
    expect(result).toEqual({ error: 'Aucune demi-journée modifiée.' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('reports a generic failure and revalidates nothing when the update itself errors', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    chain.select.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'permission denied' },
    })
    const result = await updateSessions(bulkFormData({ applyTarget: 'on', target: '2' }))
    expect(result).toEqual({ error: 'Modification impossible.' })
    expect(revalidatePath).not.toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('keeps parseTarget and parsePlaces asymmetric through the bulk path', async () => {
    // A blank "personnes" means "I did not answer" → 1. A blank "places"
    // means "no public places" → 0. Defaulting places to 1 would open a
    // half-day to the public by accident.
    await updateSessions(bulkFormData({ applyTarget: 'on', target: '' }))
    expect(chain.update).toHaveBeenCalledWith({ target: 1 })

    chain.update.mockClear()
    await updateSessions(bulkFormData({ applyPublicCapacity: 'on', publicCapacity: '' }))
    expect(chain.update).toHaveBeenCalledWith({ public_capacity: 0 })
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
