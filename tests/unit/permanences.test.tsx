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
    publicRegistration: false,
    publicCapacity: 0,
    registrationCount: 0,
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
    expect(html).toContain('1 inscrit sur 2')
    expect(html).toContain('Jeanne Dupont')
    // The count must be the real number, not a substring match against the
    // viewer's own id or some other coincidental "1" in the markup.
    expect(html).not.toContain(OTHER)
  })

  it('pluralises the count noun except at zero and one', () => {
    const zero = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(zero).toContain('0 inscrit sur 2')

    const two = renderToStaticMarkup(
      <Permanences
        sessions={[session({ memberIds: [VIEWER, OTHER], memberNames: ['Archer A', 'Archer B'] })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(two).toContain('2 inscrits sur 2')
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
    // memberIds includes VIEWER here (not the brief's empty-array fixture)
    // so this test can actually see a leak through the roster line, not
    // just through a hidden form field.
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[session({ memberIds: [VIEWER], memberNames: ['Moi'] })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    // A field naming the profile would be a parameter the caller controls,
    // and the policy would then be enforcing a value the attacker supplied.
    expect(html).not.toContain(VIEWER)
  })

  it('names the hidden fields the server actions read, by exact name', () => {
    // roster-actions.ts reads formData.get('sessionId') and
    // formData.get('slug') by name. Because the <form> action is a
    // function whose return value the component discards, a renamed or
    // deleted field fails silently at runtime — every join/leave becomes a
    // no-op with no error and no visible symptom. These assertions are the
    // only thing that catches that regression.
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).toContain('name="sessionId"')
    expect(html).toContain('name="slug"')
  })

  it('shows an unavailable message to a signed-in viewer instead of going silent', () => {
    // Silent degradation here reads as "there is nothing to do", which is
    // the costliest wrong answer during the permanences drive.
    const html = renderToStaticMarkup(
      <Permanences sessions={[]} viewerId={VIEWER} eventSlug="prix-general" unavailable />,
    )
    expect(html).toContain('Les permanences sont momentanément indisponibles.')
  })

  it('still renders nothing for an anonymous visitor even when unavailable', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[]} viewerId={null} eventSlug="prix-general" unavailable />,
    )
    expect(html).toBe('')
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

  it('says nothing about external registration on a members-only session', () => {
    const html = renderToStaticMarkup(
      <Permanences sessions={[session()]} viewerId={VIEWER} eventSlug="prix-general" />,
    )
    expect(html).not.toContain('archer')
  })

  it('shows the count line, worded in French, when the session is open to the public', () => {
    // "No detail" beyond the count is not something this component could
    // fail to prove either way — RosterSession carries no registrant name,
    // email or phone for it to leak, only the aggregate registrationCount.
    // The property that actually matters — the count line's presence
    // tracks publicRegistration, not just some wording that happens to
    // exist right now — is covered separately below.
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[session({ publicRegistration: true, publicCapacity: 12, registrationCount: 3 })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).toContain('3 archers inscrits')
  })

  it('the count line appears when the session is open, and survives closing it while registrants remain', () => {
    // Un-ticking "Ouvert au public" does not remove existing registrants —
    // the members staffing this half-day still need to know visiting
    // archers are coming. The gate is `publicRegistration ||
    // registrationCount > 0`, the same fix f97277f applied on the admin
    // screen: a session that is open shows the line, and a session that
    // has since been closed but still carries registrants must keep
    // showing it too.
    const registrationCount = 3
    const open = renderToStaticMarkup(
      <Permanences
        sessions={[session({ publicRegistration: true, publicCapacity: 12, registrationCount })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    const closedWithRegistrants = renderToStaticMarkup(
      <Permanences
        sessions={[session({ publicRegistration: false, publicCapacity: 12, registrationCount })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    // Matched against "N archer", not the bare digit — registrationCount=3
    // also appears inside unrelated Tailwind classes like "mt-3", so a bare
    // `toContain('3')` would pass or fail for reasons that have nothing to
    // do with the gate.
    expect(open).toContain(`${registrationCount} archer`)
    expect(closedWithRegistrants).toContain(`${registrationCount} archer`)
  })

  it('the count line does not appear for a session that is closed and has never had a registrant', () => {
    // The other half of the gate: an ordinary members-only permanence
    // (range gardening, for instance), never opened and never registered
    // against, must still show nothing — this is not a blanket "always
    // show the line" regression.
    const html = renderToStaticMarkup(
      <Permanences
        sessions={[session({ publicRegistration: false, publicCapacity: 0, registrationCount: 0 })]}
        viewerId={VIEWER}
        eventSlug="prix-general"
      />,
    )
    expect(html).not.toContain('archer')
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
