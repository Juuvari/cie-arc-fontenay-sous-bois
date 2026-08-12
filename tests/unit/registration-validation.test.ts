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

  it('keeps a French phone number written with spaces', () => {
    const result = validateRegistration(good)
    expect('input' in result && result.input.phone).toBe('06 00 00 00 00')
  })
})

describe('messageFor', () => {
  it('confirms with the date and the slot in French', () => {
    expect(messageFor('ok', '2026-05-16', 'matin')).toContain('samedi 16 mai 2026')
    expect(messageFor('ok', '2026-05-16', 'matin')).toContain('Matin')
  })

  it('says the half-day is full', () => {
    expect(messageFor('complet', '2026-05-16', 'matin')).toContain('complète')
  })

  it('says registration is not open', () => {
    expect(messageFor('ferme', '2026-05-16', 'matin')).toContain('ne sont pas ouvertes')
  })

  it('says the person is already registered', () => {
    expect(messageFor('doublon', '2026-05-16', 'matin')).toContain('déjà inscrit')
  })
})
