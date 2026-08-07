import { describe, it, expect } from 'vitest'
import { NAV_ITEMS, VIE_ITEMS, isActive, isItemActive, type NavItem } from '@/lib/nav'

describe('NAV_ITEMS', () => {
  it('lists the five top-level sections in order', () => {
    expect(NAV_ITEMS.map((item) => item.href)).toEqual([
      '/la-compagnie',
      '/tradition-et-chevalerie',
      '/pratiquer',
      '/actualites',
      '/contacts',
    ])
  })

  it('labels every item in French', () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual([
      'La Compagnie',
      'Tradition',
      'Pratiquer',
      'Vie de la compagnie',
      'Contact',
    ])
  })

  it('no longer offers agenda and galerie as top-level items', () => {
    const hrefs = NAV_ITEMS.map((item) => item.href)
    expect(hrefs).not.toContain('/agenda')
    expect(hrefs).not.toContain('/galerie')
  })

  it('gives only the grouped item extra owned paths', () => {
    const withGroups = NAV_ITEMS.filter((item) => item.alsoOwns !== undefined)
    expect(withGroups).toHaveLength(1)
    expect(withGroups[0].href).toBe('/actualites')
    expect(withGroups[0].alsoOwns).toEqual(['/agenda', '/galerie'])
  })
})

describe('VIE_ITEMS', () => {
  it('lists the three grouped pages, actualités first', () => {
    expect(VIE_ITEMS).toEqual([
      { label: 'Actualités', href: '/actualites' },
      { label: 'Agenda', href: '/agenda' },
      { label: 'Galerie', href: '/galerie' },
    ])
  })

  it('starts at the same page the header item points to', () => {
    const grouped = NAV_ITEMS.find((item) => item.label === 'Vie de la compagnie')!
    expect(VIE_ITEMS[0].href).toBe(grouped.href)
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

describe('isItemActive', () => {
  const grouped: NavItem = {
    label: 'Vie de la compagnie',
    href: '/actualites',
    alsoOwns: ['/agenda', '/galerie'],
  }
  const plain: NavItem = { label: 'Pratiquer', href: '/pratiquer' }

  it('is active on the item’s own path', () => {
    expect(isItemActive('/actualites', grouped)).toBe(true)
  })

  it('is active on each owned path', () => {
    expect(isItemActive('/agenda', grouped)).toBe(true)
    expect(isItemActive('/galerie', grouped)).toBe(true)
  })

  it('is active on a child of an owned path', () => {
    expect(isItemActive('/agenda/prix-general-2027', grouped)).toBe(true)
    expect(isItemActive('/galerie/tir-du-roy', grouped)).toBe(true)
    expect(isItemActive('/actualites/resultats', grouped)).toBe(true)
  })

  it('is not active on an unrelated path', () => {
    expect(isItemActive('/pratiquer', grouped)).toBe(false)
    expect(isItemActive('/', grouped)).toBe(false)
  })

  it('does not match an owned path’s sibling prefix', () => {
    expect(isItemActive('/agenda-des-clubs', grouped)).toBe(false)
  })

  it('behaves exactly like isActive for an item with no owned paths', () => {
    for (const path of ['/pratiquer', '/pratiquer/ecole-de-tir', '/pratiquer-ailleurs', '/']) {
      expect(isItemActive(path, plain)).toBe(isActive(path, plain.href))
    }
  })
})
