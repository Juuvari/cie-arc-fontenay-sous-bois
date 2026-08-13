import { describe, expect, it } from 'vitest'
import { messageFor, validateRegistration } from '@/lib/registration-input'

const good = {
  firstName: 'Camille',
  lastName: 'Durand',
  email: 'camille@example.test',
  phone: '06 00 00 00 00',
  club: 'Compagnie de Vincennes',
}

describe('validateRegistration', () => {
  it('accepts a complete entry and trims it', () => {
    const result = validateRegistration({ ...good, firstName: '  Camille  ' })
    expect('input' in result && result.input.firstName).toBe('Camille')
  })

  it.each(['firstName', 'lastName', 'email', 'phone', 'club'] as const)(
    'refuses a missing %s',
    (field) => {
      const result = validateRegistration({ ...good, [field]: '   ' })
      expect('error' in result).toBe(true)
    },
  )

  it('refuses an address that is not an email', () => {
    const result = validateRegistration({ ...good, email: 'camille-at-example' })
    expect('error' in result && result.error).toContain('e-mail')
  })

  it('refuses an absurdly long field rather than passing it to Postgres', () => {
    const result = validateRegistration({ ...good, club: 'x'.repeat(300) })
    expect('error' in result).toBe(true)
  })

  // Boundary pair on a field other than `club`, since 300 characters alone
  // does not pin down where the real limit (120) actually sits.
  it('accepts a field exactly at the length limit', () => {
    const result = validateRegistration({ ...good, firstName: 'x'.repeat(120) })
    expect('input' in result).toBe(true)
  })

  it('refuses a field one character over the length limit', () => {
    const result = validateRegistration({ ...good, firstName: 'x'.repeat(121) })
    expect('error' in result).toBe(true)
  })

  it('keeps a French phone number written with spaces', () => {
    const result = validateRegistration(good)
    expect('input' in result && result.input.phone).toBe('06 00 00 00 00')
  })

  it.each(['firstName', 'lastName', 'email', 'phone', 'club'] as const)(
    'refuses an embedded newline in %s',
    (field) => {
      // firstName reaches registration-email.ts as `Bonjour ${firstName},`
      // in a plain-text mail body sent to an address the submitter chose
      // and nobody verifies. .trim() only strips leading/trailing
      // whitespace — an embedded \n in the middle of the value survives it
      // and becomes an injected line in a mail sent from the club's own
      // domain. Every field gets the same check, not only the one the
      // email template happens to use today.
      const result = validateRegistration({
        ...good,
        [field]: field === 'email' ? `victime@example.test\nX-Injected: yes` : `Camille\nBonjour,`,
      })
      expect('error' in result).toBe(true)
    },
  )

  it('refuses a carriage return the same way', () => {
    const result = validateRegistration({ ...good, firstName: 'Camille\rBonjour,' })
    expect('error' in result).toBe(true)
  })

  it('refuses a bare control character that is not whitespace at all', () => {
    const result = validateRegistration({ ...good, club: 'Club\x07Bell' })
    expect('error' in result).toBe(true)
  })
})

describe('messageFor', () => {
  it('confirms with the date and the slot in French', () => {
    expect(messageFor('ok', '2026-05-16', 'matin')).toContain('samedi 16 mai 2026')
    expect(messageFor('ok', '2026-05-16', 'matin')).toContain('Matin')
  })

  it('says the half-day is full', () => {
    const message = messageFor('complet', '2026-05-16', 'matin')
    expect(message).toContain('complète')
    // A constant with no date would also pass a bare keyword check.
    expect(message).toContain('samedi 16 mai 2026')
  })

  it('says registration is not open', () => {
    expect(messageFor('ferme', '2026-05-16', 'matin')).toContain('ne sont pas ouvertes')
  })

  it('says the person is already registered', () => {
    const message = messageFor('doublon', '2026-05-16', 'matin')
    expect(message).toContain('déjà inscrit')
    expect(message).toContain('samedi 16 mai 2026')
  })
})
