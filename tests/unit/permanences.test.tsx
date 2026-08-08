import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Permanences } from '@/components/agenda/Permanences'
import type { RosterSession } from '@/lib/rosters'

const VIEWER = '11111111-1111-1111-1111-111111111111'
const OTHER = '22222222-2222-2222-2222-222222222222'

function session(overrides: Partial<RosterSession> = {}): RosterSession {
  return {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    sessionDate: '2026-05-16',
    slot: 'matin',
    target: 2,
    note: '',
    memberIds: [],
    memberNames: [],
    ...overrides,
  }
}

describe('Permanences', () => {
  it('renders nothing at all when the event has no session', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).toBe('')
  })

  it('renders nothing when the viewer is not signed in', () => {
    // loadRoster already returns an empty list for a caller RLS refuses, so
    // this is belt and braces — but a null viewer has no button to press and
    // a half-rendered block would only confuse.
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={null} eventSlug="prix-general" />,
    )
    expect(html).toBe('')
  })

  it('shows the date in French with the slot label', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).toContain('samedi 16 mai 2026')
    expect(html).toContain('Matin')
  })

  it('counts the signed-up members against the target', () => {
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[session({ memberIds: [OTHER], memberNames: ['Jeanne Dupont'] })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).toContain('1/2')
    expect(html).toContain('Jeanne Dupont')
  })

  it('marks an understaffed session in words, not by colour alone', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).toContain('Il manque du monde')
  })

  it('does not mark a session that has reached its target', () => {
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[
          session({ memberIds: [VIEWER, OTHER], memberNames: ['Archer A', 'Archer B'] }),
        ]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).not.toContain('Il manque du monde')
  })

  it('offers to sign the viewer up when they are not on the session', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).toContain('Je m’inscris')
    expect(html).not.toContain('Me désinscrire')
  })

  it('offers to remove the viewer when they are already on it', () => {
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[session({ memberIds: [VIEWER], memberNames: ['Moi'] })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).toContain('Me désinscrire')
    expect(html).not.toContain('Je m’inscris')
  })

  it('never puts the member id in the form — identity comes from the session', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    // A field naming the profile would be a parameter the caller controls,
    // and the policy would then be enforcing a value the attacker supplied.
    expect(html).not.toContain(VIEWER)
  })

  it('shows the note when the club has filled one in', () => {
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[session({ note: 'accueil à partir de 9h' })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).toContain('accueil à partir de 9h')
  })

  it('uses no brass label on the parchment-2 surface', () => {
    // --laiton on --parchemin-2 is 2.95:1, below the 3:1 floor and well
    // below the 4.5:1 small text needs. --sauge on --parchemin-2 is 4.99:1.
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).not.toContain('text-laiton')
    expect(html).not.toContain('hover:text-laiton')
  })
})
