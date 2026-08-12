import { describe, expect, it } from 'vitest'
import { registrationEmail } from '@/lib/registration-email'

const args = {
  eventTitle: 'Prix général',
  sessionDate: '2026-05-16',
  slot: 'matin' as const,
  firstName: 'Camille',
}

describe('registrationEmail', () => {
  it('names the event in the subject', () => {
    expect(registrationEmail(args).subject).toContain('Prix général')
  })

  it('states the date in French and the slot', () => {
    const { text } = registrationEmail(args)
    expect(text).toContain('samedi 16 mai 2026')
    expect(text).toContain('Matin')
  })

  it('greets the archer by their first name', () => {
    expect(registrationEmail(args).text).toContain('Camille')
  })

  it('tells them how to cancel', () => {
    // There is no self-service cancellation this cycle, so the mail must say
    // what to do instead — otherwise the only route is silence.
    expect(registrationEmail(args).text).toContain('annuler')
  })

  it('renders the afternoon slot too', () => {
    const { text } = registrationEmail({ ...args, slot: 'apres_midi' })
    expect(text).toContain('Après-midi')
  })

  it('never states a price, an hour or an address', () => {
    // This module's own docblock invites the club to rewrite the wording;
    // nothing else guards against a rewrite quietly inventing a detail
    // nobody has confirmed. Spec: no price, no hour, no address.
    const { subject, text } = registrationEmail(args)
    expect(`${subject} ${text}`).not.toMatch(/\d{1,2}\s?h\b|€|\d{1,2}\s?(rue|avenue|allée)/i)
  })
})
