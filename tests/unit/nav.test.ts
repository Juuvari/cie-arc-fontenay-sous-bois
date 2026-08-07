import { describe, it, expect } from 'vitest'
import { NAV_ITEMS, isActive } from '@/lib/nav'

describe('NAV_ITEMS', () => {
  it('lists the seven top-level sections in order', () => {
    expect(NAV_ITEMS.map((item) => item.href)).toEqual([
      '/la-compagnie',
      '/tradition-et-chevalerie',
      '/pratiquer',
      '/actualites',
      '/agenda',
      '/galerie',
      '/contacts',
    ])
  })

  it('labels every item in French', () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual([
      'La Compagnie',
      'Tradition',
      'Pratiquer',
      'Actualités',
      'Agenda',
      'Galerie',
      'Contact',
    ])
  })

  it('offers the agenda', () => {
    expect(NAV_ITEMS.map((item) => item.href)).toContain('/agenda')
  })
})

describe('isActive', () => {
  it('matches an exact path', () => {
    expect(isActive('/pratiquer', '/pratiquer')).toBe(true)
  })

  it('matches a nested path', () => {
    expect(isActive('/pratiquer/ecole-de-tir', '/pratiquer')).toBe(true)
  })

  it('does not match a different section', () => {
    expect(isActive('/galerie', '/pratiquer')).toBe(false)
  })

  it('does not match a section that merely shares a prefix', () => {
    expect(isActive('/pratiquer-ailleurs', '/pratiquer')).toBe(false)
  })

  it('matches the homepage only exactly', () => {
    expect(isActive('/', '/')).toBe(true)
    expect(isActive('/galerie', '/')).toBe(false)
  })

  it('does not mark the agenda active on a similarly named path', () => {
    expect(isActive('/agenda-des-clubs', '/agenda')).toBe(false)
    expect(isActive('/agenda/concours-en-salle-2026', '/agenda')).toBe(true)
  })
})
