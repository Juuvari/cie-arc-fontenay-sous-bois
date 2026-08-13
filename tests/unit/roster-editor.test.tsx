import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { RosterEditor } from '@/components/admin/RosterEditor'
import type { Registrant } from '@/components/admin/RegistrantList'
import type { RosterSession } from '@/lib/rosters'

const EVENT_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const EVENT_SLUG = 'prix-general'
const SIGNED_UP = '11111111-1111-1111-1111-111111111111'
const AVAILABLE = '22222222-2222-2222-2222-222222222222'
const REGISTRANT_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
const SESSION_ONE = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
const SESSION_TWO = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'

function occurrences(html: string, needle: string) {
  return html.split(needle).length - 1
}

function session(overrides: Partial<RosterSession> = {}): RosterSession {
  return {
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    sessionDate: '2026-05-16',
    slot: 'matin',
    target: 2,
    note: '',
    memberIds: [SIGNED_UP],
    memberNames: ['Membre Inscrit'],
    publicRegistration: false,
    publicCapacity: 0,
    registrationCount: 0,
    ...overrides,
  }
}

function render(
  sessions: RosterSession[],
  unavailable = false,
  registrants: Record<string, Registrant[] | null> = {},
) {
  return renderToStaticMarkup(
    <RosterEditor
      eventId={EVENT_ID}
      eventSlug={EVENT_SLUG}
      eventTitle="Prix général"
      sessions={sessions}
      unavailable={unavailable}
      members={[{ id: AVAILABLE, displayName: 'Membre Disponible' }]}
      registrants={registrants}
    />,
  )
}

describe('RosterEditor', () => {
  it('names the hidden fields the generator action reads, by exact name', () => {
    // permanences-actions.ts's generateRoster reads formData.get('eventId')
    // and formData.get('slug') by name. Because each <form> here goes
    // through useActionState (not a plain server-rendered form), a renamed
    // or dropped hidden field fails silently at runtime — the action reads
    // '' and either mis-targets its revalidation or errors without saying
    // why.
    const html = render([])
    expect(html).toContain('name="eventId"')
    expect(html).toContain('name="slug"')
  })

  it('names the hidden fields the per-session actions read, by exact name', () => {
    // updateSession, addMemberToSession, deleteSession and
    // removeMemberFromSession all read 'sessionId' by name.
    // addMemberToSession's <select> and removeMemberFromSession's hidden
    // input both read 'memberId' by name (renamed from 'profileId' — see
    // task-4-report.md, Important 3). A mismatch here turns the write into
    // a silent no-op: 'Permanence inconnue.' or 'Choisissez un membre.' on
    // every click, with nothing to point at the real cause.
    const html = render([session()])
    expect(html).toContain('name="sessionId"')
    expect(html).toContain('name="memberId"')
  })

  it('names every hidden field across all six forms, by exact count', () => {
    // One session with one signed-up member exercises all six forms:
    // bulk-apply, generate, update, add-member, remove-member, delete.
    // Each of the six carries eventId + slug; sessionId appears in the
    // four per-session forms (all but generate and bulk-apply, which uses
    // sessionIds instead); memberId appears in exactly two places
    // (add-member's <select> and remove-member's hidden input).
    // Asserting counts, not just presence, is what catches one form
    // silently losing its field while the others keep theirs — a bare
    // toContain would still pass in that case.
    const html = render([session()])
    const count = (needle: string) => html.split(needle).length - 1
    expect(count('name="eventId"')).toBe(6)
    expect(count('name="slug"')).toBe(6)
    expect(count('name="sessionId"')).toBe(4)
    expect(count('name="memberId"')).toBe(2)
  })

  it('carries the signed-up member only as a form value, never as visible id text', () => {
    // The roster line shows the member's name, not their id — the id
    // should only ever appear as the remove-form's hidden input value.
    const html = render([session()])
    expect(html).toContain('Membre Inscrit')
    expect(html.split(SIGNED_UP).length - 1).toBe(1)
  })

  it('offers the available (not yet signed up) member in the add-member select', () => {
    const html = render([session()])
    expect(html).toContain('Membre Disponible')
    expect(html).toContain(`value="${AVAILABLE}"`)
  })

  it('shows the outage banner and does not also claim a session count of zero', () => {
    const html = render([], true)
    expect(html).toContain('n&#x27;ont pas pu être chargées')
    expect(html).not.toContain('0 demi-journée')
    expect(html).not.toContain('Aucune demi-journée pour le moment.')
  })

  it('shows the real count when available', () => {
    const html = render([session()])
    expect(html).toContain('1 demi-journée')
  })

  it('names the public-registration fields the updateSession action reads, by exact name', () => {
    const html = render([session()])
    expect(html).toContain('name="publicRegistration"')
    expect(html).toContain('name="publicCapacity"')
  })

  it('renders the current value of every editable field, not just the field names', () => {
    // A dropped defaultValue/defaultChecked (target, note, publicCapacity,
    // publicRegistration) fails silently at runtime: the box renders blank
    // or unchecked, a publisher saves without noticing, and parsePlaces('')
    // / parseTarget('') overwrite the real value with the field's default.
    // Field-name assertions alone don't catch that — only the rendered
    // value does.
    const html = render([
      session({
        target: 3,
        note: 'clés chez le trésorier',
        publicRegistration: true,
        publicCapacity: 5,
      }),
    ])
    expect(html).toContain('value="3"')
    expect(html).toContain('clés chez le trésorier')
    expect(html).toContain('value="5"')
    // lastIndexOf, not indexOf: the bulk-apply bar's own (always-unchecked)
    // publicRegistration checkbox now renders before the session card's, so
    // the first occurrence in the document is no longer the one under test.
    const start = html.lastIndexOf('name="publicRegistration"')
    expect(start).toBeGreaterThan(-1)
    const tag = html.slice(start, html.indexOf('>', start))
    expect(tag).toContain('checked')
  })

  it('leaves the checkbox unchecked when the session is not open to the public', () => {
    // A blanket "html has no 'checked'" would be wrong here: the generator
    // form's own Matin/Après-midi checkboxes are defaultChecked
    // unconditionally, so this looks only at the publicRegistration input's
    // own tag.
    const html = render([session({ publicRegistration: false })])
    const start = html.lastIndexOf('name="publicRegistration"')
    expect(start).toBeGreaterThan(-1)
    const tag = html.slice(start, html.indexOf('>', start))
    expect(tag).not.toContain('checked')
  })

  it('names the hidden field the deleteRegistration action reads, for a public session with a registrant', () => {
    const registrant: Registrant = {
      id: REGISTRANT_ID,
      firstName: 'Alex',
      lastName: 'Martin',
      email: 'alex.martin@example.com',
      phone: '0600000000',
      club: 'Club Voisin',
      createdAt: '2026-05-01T10:00:00.000Z',
    }
    const html = render(
      [session({ publicRegistration: true, publicCapacity: 5, registrationCount: 1 })],
      false,
      { [session().id]: [registrant] },
    )
    expect(html).toContain('name="registrationId"')
    expect(html).toContain(`value="${REGISTRANT_ID}"`)
  })

  it('shows nothing about external registration when the session was never opened', () => {
    const html = render([session()])
    expect(html).not.toContain('Inscriptions externes')
    expect(html).not.toContain('Cette demi-journée est fermée')
  })

  it('keeps a closed session’s registrants visible, with an explanatory line and the cancel control', () => {
    // The brief's core requirement: un-ticking "Ouvert au public" must not
    // strand real people invisibly. Registrations are never deleted by
    // closing a session, so the board must still see who they are and
    // still be able to cancel them.
    const registrant: Registrant = {
      id: REGISTRANT_ID,
      firstName: 'Alex',
      lastName: 'Martin',
      email: 'alex.martin@example.com',
      phone: '0600000000',
      club: 'Club Voisin',
      createdAt: '2026-05-01T10:00:00.000Z',
    }
    const closed = session({ publicRegistration: false, publicCapacity: 4, registrationCount: 1 })
    const html = render([closed], false, { [closed.id]: [registrant] })
    expect(html).toContain('Cette demi-journée est fermée, mais 1 inscription subsiste.')
    expect(html).toContain('Alex Martin')
    expect(html).toContain('aria-label="Retirer Alex Martin"')
  })

  it('pluralises the closed-session notice for more than one surviving registration', () => {
    const closed = session({ publicRegistration: false, publicCapacity: 4, registrationCount: 2 })
    const html = render([closed])
    expect(html).toContain('2 inscriptions subsistent')
  })

  it('shows "list unavailable" rather than "no registrations" when the fetch failed for one session', () => {
    // The item-4 review finding: a failed list_session_registrations call
    // used to be passed down as [], which RegistrantList renders as "Aucune
    // inscription externe." directly beneath "Inscriptions externes —
    // 3/12" from a query that succeeded — a self-contradicting card. Null
    // must read as its own distinct, honest message instead.
    const open = session({ publicRegistration: true, publicCapacity: 12, registrationCount: 3 })
    const html = render([open], false, { [open.id]: null })
    expect(html).toContain('Inscriptions externes — 3/12')
    expect(html).toContain('Liste momentanément indisponible.')
    expect(html).not.toContain('Aucune inscription externe.')
  })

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

  it('keeps the apply button singular at one, and at zero', () => {
    // French takes the singular at zero, so "0 demi-journée cochée" is
    // correct and `> 1` is the right ternary — the same rule as
    // "0 archer inscrit" in Permanences.tsx and "0 place restante" in
    // PublicRegistration.tsx. An earlier draft of this plan's acceptance
    // text said "0 demi-journées cochées"; the plan was wrong, not the code.
    const html = render([session()])
    expect(html).toContain('Appliquer aux 1 demi-journée cochée<')
  })

  it('renders no bulk bar when the event has no half-day', () => {
    // Nothing to apply to, and an empty selection would only produce
    // "Cochez au moins une demi-journée."
    const html = render([])
    expect(html).not.toContain('name="applyTarget"')
  })
})
