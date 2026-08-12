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

function render(sessions: PublicSession[]) {
  return renderToStaticMarkup(
    <PublicRegistration
      sessions={sessions}
      eventSlug="prix-general"
      eventTitle="Prix général"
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

  it('carries the hidden fields the action keys on', () => {
    // Dropping one of these turns every submission into "Demi-journée
    // inconnue." with no test failing anywhere else.
    const html = render([session()])
    expect(html).toContain('name="sessionId"')
    expect(html).toContain('name="slug"')
    expect(html).toContain('name="sessionDate"')
    expect(html).toContain('name="slot"')
    expect(html).toContain('name="eventTitle"')
  })

  it('carries the honeypot', () => {
    expect(render([session()])).toContain('name="site"')
  })

  it('shows the note when the board wrote one', () => {
    expect(render([session({ note: 'accueil au pas de tir' })])).toContain(
      'accueil au pas de tir',
    )
  })

  it('tells the visitor what their details are used for', () => {
    expect(render([session()])).toContain('supprimées')
  })

  it('uses no brass label on the parchment-2 surface', () => {
    const html = render([session()])
    expect(html).not.toContain('text-laiton')
    expect(html).not.toContain('hover:text-laiton')
  })
})
