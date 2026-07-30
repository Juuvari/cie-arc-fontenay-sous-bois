import { describe, it, expect } from 'vitest'
import { NAV_ITEMS, isActive } from '@/lib/nav'

describe('NAV_ITEMS', () => {
  it('lists the six top-level sections in order', () => {
    expect(NAV_ITEMS.map((item) => item.href)).toEqual([
      '/la-compagnie',
      '/tradition-et-chevalerie',
      '/pratiquer',
      '/actualites',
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
      'Galerie',
      'Contact',
    ])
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
})
