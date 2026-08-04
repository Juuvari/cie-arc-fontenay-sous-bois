import { describe, expect, it } from 'vitest'
import {
  BUREAU_ROLES,
  TITRES,
  bureauRoleLabel,
  titreLabel,
} from '@/lib/club-titles'

describe('club titles', () => {
  it('labels every slug it declares', () => {
    for (const slug of BUREAU_ROLES) expect(bureauRoleLabel(slug)).toBeTruthy()
    for (const slug of TITRES) expect(titreLabel(slug)).toBeTruthy()
  })

  it('returns null for no title rather than an empty label', () => {
    expect(bureauRoleLabel(null)).toBeNull()
    expect(titreLabel(null)).toBeNull()
  })

  it('returns null for an unknown slug instead of rendering the slug', () => {
    expect(bureauRoleLabel('grand-manitou')).toBeNull()
    expect(titreLabel('grand-manitou')).toBeNull()
  })

  // The tradition titles are invariable: a woman who wins the tir is
  // empereur, and direction.mdx lists women as Censeur, Roy and
  // Connétable. The bureau titles do inflect — the same page writes
  // "Secrétaire générale" for one holder and "Trésorier général" for
  // another — and one label serves whoever holds the office, so those
  // carry the inclusive form.
  it('keeps the tradition titles uninflected', () => {
    for (const slug of TITRES) {
      expect(titreLabel(slug)).not.toContain('·')
    }
  })

  it('gives the inflected bureau titles their inclusive form', () => {
    expect(bureauRoleLabel('secretaire_general')).toContain('·')
    expect(bureauRoleLabel('tresorier_general')).toContain('·')
  })
})
