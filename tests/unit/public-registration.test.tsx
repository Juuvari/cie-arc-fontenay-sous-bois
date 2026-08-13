import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { PublicRegistration } from '@/components/agenda/PublicRegistration'
import type { PublicSession } from '@/lib/public-sessions'

function session(overrides: Partial<PublicSession> = {}): PublicSession {
  return {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    sessionDate: '2026-05-16',
    slot: 'matin',
    note: '',
    placesRestantes: 4,
    ...overrides,
  }
}

function render(sessions: PublicSession[], unavailable = false) {
  return renderToStaticMarkup(
    <PublicRegistration
      sessions={sessions}
      eventSlug="prix-general"
      unavailable={unavailable}
    />,
  )
}

describe('PublicRegistration', () => {
  it('renders nothing when no session is open', () => {
    // An event with no public session — every gardening permanence — must be
    // untouched.
    expect(render([])).toBe('')
  })

  it('shows the date in French with the slot', () => {
    const html = render([session()])
    expect(html).toContain('samedi 16 mai 2026')
    expect(html).toContain('Matin')
  })

  it('states the places remaining', () => {
    expect(render([session({ placesRestantes: 4 })])).toContain('4 places')
  })

  it('uses the singular for the last place', () => {
    // Deleting either ternary in the pluralisation would still pass a
    // 4-places assertion; the boundary is the only case that catches it,
    // and it is also the most urgent moment for a visiting archer.
    const html = render([session({ placesRestantes: 1 })])
    expect(html).toContain('1 place restante')
    expect(html).not.toContain('1 places restantes')
  })

  it('says complet and offers no form when the places are gone', () => {
    const html = render([session({ placesRestantes: 0 })])
    expect(html).toContain('Complet')
    expect(html).not.toContain('name="firstName"')
  })

  it('carries every field the registration needs', () => {
    const html = render([session()])
    for (const field of ['firstName', 'lastName', 'email', 'phone', 'club']) {
      expect(html).toContain(`name="${field}"`)
    }
  })

  it('carries the hidden fields the action keys on, and no others', () => {
    // Dropping sessionId or slug turns every submission into "Demi-journée
    // inconnue.", and dropping slot fails the action's early shape check —
    // registerForSession reads exactly these three from the form.
    // sessionDate and eventTitle are deliberately absent: the action reads
    // the confirmation's date, slot and event title from the database row
    // under its own lock, never from the form, so sending client copies
    // here would be dead weight that invites a future maintainer to wire a
    // stale value back into a message.
    const html = render([session()])
    expect(html).toContain('name="sessionId"')
    expect(html).toContain('name="slug"')
    expect(html).toContain('name="slot"')
    expect(html).not.toContain('name="sessionDate"')
    expect(html).not.toContain('name="eventTitle"')
  })

  it('keys each session on its own id, not the first one rendered', () => {
    // A test with a single session would still pass if the hidden
    // sessionId input were hardcoded to that one session's id, or left
    // empty — every archer would then book whichever half-day happened to
    // render first.
    const first = session({ id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' })
    const second = session({ id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' })
    const html = render([first, second])
    expect(html).toContain('value="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"')
    expect(html).toContain('value="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"')
  })

  it('carries the honeypot, hidden from sighted and keyboard users', () => {
    // Asserting only the field's name would still pass if the aria-hidden
    // wrapper, the h-0 w-0 overflow-hidden sizing, or tabIndex={-1} were
    // dropped — any of which exposes the trap to a real human, who then
    // gets a soft error for filling in a field they could see.
    const html = render([session()])
    expect(html).toContain('name="site"')
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('tabindex="-1"')
    expect(html).toContain('h-0 w-0 overflow-hidden')
  })

  it('shows the note when the board wrote one', () => {
    expect(render([session({ note: 'accueil au pas de tir' })])).toContain(
      'accueil au pas de tir',
    )
  })

  it('tells the visitor what their details are used for, without promising deletion', () => {
    // The block must not claim a retention mechanism that does not exist:
    // no cron, no scheduled purge, nothing tied to the event's date. Assert
    // the honest sentence rather than a keyword — pinning on a substring
    // like "supprimées" is exactly what let the false promise slip through
    // once already.
    const html = render([session()])
    expect(html).toContain(
      'Vos coordonnées ne servent qu’à l’organisation de cet événement. Pour les faire supprimer,',
    )
    expect(html).not.toContain('supprimées après')

    // "écrivez-nous" is the only route an archer has — there is no
    // self-service cancellation — so it must lead somewhere. An instruction
    // to get in touch that links nowhere is the same defect as the email's
    // "répondez à ce courriel" pointing at an unmonitored sandbox sender.
    expect(html).toContain('href="/contacts"')
    expect(html).toContain('écrivez-nous')
  })

  it('gives each session its own accessible names, not a shared one', () => {
    // A page with several open half-days must not repeat "Je m'inscris"
    // with nothing tying it to a date — the same defect Permanences.tsx
    // was fixed for in an earlier cycle.
    const first = session({ id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', sessionDate: '2026-05-16' })
    const second = session({ id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', sessionDate: '2026-05-17' })
    const html = render([first, second])
    expect(html).toContain('aria-label="Je m’inscris — samedi 16 mai 2026 Matin"')
    expect(html).toContain('aria-label="Je m’inscris — dimanche 17 mai 2026 Matin"')
  })

  it('shows an unavailable message and no form during an outage, not silence', () => {
    // An empty sessions array during an outage must not read as "no
    // session is open to the public" — that is the costlier wrong answer,
    // since it tells a visiting archer the club takes no outside entries at
    // all. Mirrors Permanences.tsx's own unavailable branch.
    const html = render([], true)
    expect(html).toContain('Inscription')
    expect(html).toContain('momentanément indisponibles')
    expect(html).not.toContain('name="firstName"')
  })

  it('uses no brass label on the parchment-2 surface', () => {
    const html = render([session()])
    expect(html).not.toContain('text-laiton')
    expect(html).not.toContain('hover:text-laiton')
  })
})
