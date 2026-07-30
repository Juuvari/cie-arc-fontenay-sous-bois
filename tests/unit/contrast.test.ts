import { describe, it, expect } from 'vitest'
import { contrastRatio } from '@/lib/contrast'

const NUIT = '#14251B'
const FORET = '#1F3D2B'
// Darkened from the spec's original #B8894A: at #B8894A the ratio against
// --parchemin is 2.77:1, below the 3:1 floor required for large text and
// borders. #A97E44 measures 3.23:1. See task-2-report.md for the full record.
const LAITON = '#A97E44'
const LAITON_CLAIR = '#D9B676'
const PARCHEMIN = '#F5F1E6'
const BODY = '#3d4249'
const SECONDARY = '#5a6159'

describe('contrastRatio', () => {
  it('returns 21 for black on white', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
  })

  it('returns 1 for identical colours', () => {
    expect(contrastRatio('#B8894A', '#B8894A')).toBeCloseTo(1, 5)
  })
})

describe('palette meets WCAG AA', () => {
  it('body text on parchment reaches 4.5:1', () => {
    expect(contrastRatio(BODY, PARCHEMIN)).toBeGreaterThanOrEqual(4.5)
  })

  it('secondary text on parchment reaches 4.5:1', () => {
    expect(contrastRatio(SECONDARY, PARCHEMIN)).toBeGreaterThanOrEqual(4.5)
  })

  it('forest headings on parchment reach 4.5:1', () => {
    expect(contrastRatio(FORET, PARCHEMIN)).toBeGreaterThanOrEqual(4.5)
  })

  it('light brass on night reaches 4.5:1 (hero body text)', () => {
    expect(contrastRatio(LAITON_CLAIR, NUIT)).toBeGreaterThanOrEqual(4.5)
  })

  it('brass on parchment reaches at least 3:1 (large text and borders only)', () => {
    expect(contrastRatio(LAITON, PARCHEMIN)).toBeGreaterThanOrEqual(3)
  })
})
