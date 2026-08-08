import { describe, it, expect } from 'vitest'
import { contrastRatio } from '@/lib/contrast'

const NUIT = '#14251B'
const FORET = '#1F3D2B'
// Darkened from the spec's original #B8894A: at #B8894A the ratio against
// --parchemin is 2.77:1, below the 3:1 floor required for large text and
// borders. #A97E44 measures 3.23:1. See task-2-report.md for the full record.
const LAITON = '#A97E44'
const LAITON_CLAIR = '#D9B676'
const SAUGE = '#3E6B4A'
const PARCHEMIN = '#F5F1E6'
// The calendar band's cell background (MonthGrid.tsx's <Band>), one step
// darker than --parchemin.
const PARCHEMIN_2 = '#EDE7D6'
const BODY = '#3d4249'
const SECONDARY = '#5a6159'
// Used for the admin login form's error alert (text-sm, small text). See
// app/globals.css and task-7-report.md.
const ALERTE = '#B91C1C'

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

  it('alert text on parchment reaches 4.5:1 (small text)', () => {
    expect(contrastRatio(ALERTE, PARCHEMIN)).toBeGreaterThanOrEqual(4.5)
  })

  // The header's account button (outline-parchemin). Its label is --foret,
  // NOT --laiton: at label-caps size (0.625rem) --laiton measures 3.23:1 on
  // parchment and --laiton-clair 1.71:1, both under the 4.5:1 small-text
  // floor. Hero's `outline` variant uses --laiton-clair correctly, because
  // it sits on a dark image, not on parchment.
  it('the account button label on parchment reaches 4.5:1', () => {
    expect(contrastRatio(FORET, PARCHEMIN)).toBeGreaterThanOrEqual(4.5)
  })

  it('the account button border on parchment reaches the 3:1 boundary floor', () => {
    expect(contrastRatio(LAITON, PARCHEMIN)).toBeGreaterThanOrEqual(3)
  })

  it('brass text on parchment is below the small-text floor, so must not be used for it', () => {
    // A guard, not a wish: if someone "fixes" the account button by making
    // its label brass to match Nous rejoindre, this states why that is wrong.
    expect(contrastRatio(LAITON, PARCHEMIN)).toBeLessThan(4.5)
    expect(contrastRatio(LAITON_CLAIR, PARCHEMIN)).toBeLessThan(4.5)
  })

  it('the calendar band’s link colour (sauge) on parchemin-2 reaches 4.5:1', () => {
    expect(contrastRatio(SAUGE, PARCHEMIN_2)).toBeGreaterThanOrEqual(4.5)
  })

  it('the calendar band’s resting text colour (foret) on parchemin-2 reaches 4.5:1', () => {
    expect(contrastRatio(FORET, PARCHEMIN_2)).toBeGreaterThanOrEqual(4.5)
  })

  // RosterEditor.tsx (task 4) uses text-alerte for every form error inside
  // the parchemin-2 session cards, including RemoveMemberForm's "Retrait
  // impossible.". This file's convention is to encode every pairing the
  // design relies on, so the alerte-on-parchemin-2 pairing gets its own
  // assertion rather than relying on the parchemin one above.
  it('alert text on parchemin-2 reaches 4.5:1 (small text)', () => {
    expect(contrastRatio(ALERTE, PARCHEMIN_2)).toBeGreaterThanOrEqual(4.5)
  })

  it('brass text on parchemin-2 is below the small-text floor, so must not be used for it', () => {
    // A guard, not a wish: if someone "fixes" the band's hover colour back
    // to brass (to match the entry links inside the day cells, which sit on
    // plain --parchemin and are fine there), this states why that is wrong
    // for the band specifically — it sits on the darker --parchemin-2, where
    // brass drops to 2.95:1, below even the 3:1 large-text floor.
    expect(contrastRatio(LAITON, PARCHEMIN_2)).toBeLessThan(4.5)
  })
})

describe('interactive states meet WCAG AA', () => {
  // Outline Button hover state: label-caps text (0.625rem, small text) on a
  // brass fill. --nuit on --laiton alone measures 4.39:1 — below the 4.5:1
  // small-text floor. Button.tsx uses a dedicated, darker hover-text colour
  // instead of --nuit for this pairing; see Button.tsx and task-2-report.md.
  const BUTTON_HOVER_TEXT = '#111F17'

  it('outline button hover text reaches 4.5:1 on brass fill (small text)', () => {
    expect(contrastRatio(BUTTON_HOVER_TEXT, LAITON)).toBeGreaterThanOrEqual(4.5)
  })
})
