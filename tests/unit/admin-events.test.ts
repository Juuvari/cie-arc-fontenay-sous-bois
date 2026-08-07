import { describe, expect, it } from 'vitest'
import { suggestEventSlug, toParisInstant } from '@/lib/admin/events'

describe('suggestEventSlug', () => {
  it('appends the year so next season does not collide', () => {
    expect(suggestEventSlug('Concours en salle', new Date('2026-11-14T09:00:00Z'), [])).toBe(
      'concours-en-salle-2026',
    )
  })

  it('uses the Paris year at a new year boundary', () => {
    // 31 December 23:30 UTC is already 1 January in Paris, so the year in
    // the slug must come from the Paris calendar, not from UTC.
    expect(suggestEventSlug('Galette des rois', new Date('2026-12-31T23:30:00Z'), [])).toBe(
      'galette-des-rois-2027',
    )
  })

  it('is documented as mangling ligatures', () => {
    // lib/slug.ts decomposes accents via NFD, which does not split the
    // ligatures œ and æ — so "Vœux" becomes "v-ux", not "voeux". This is
    // pre-existing (it affects post slugs too) and is asserted rather than
    // fixed here so the behaviour is recorded rather than discovered by a
    // club member looking at a URL. Fixing it belongs in its own change.
    expect(suggestEventSlug('Vœux', new Date('2027-01-05T12:00:00Z'), [])).toBe('v-ux-2027')
  })

  it('disambiguates when the slug is taken', () => {
    expect(
      suggestEventSlug('Concours en salle', new Date('2026-11-14T09:00:00Z'), [
        'concours-en-salle-2026',
      ]),
    ).toBe('concours-en-salle-2026-2')
  })
})

describe('toParisInstant', () => {
  it('reads a form date and time as Paris wall clock', () => {
    expect(toParisInstant('2026-11-14', '09:00').toISOString()).toBe('2026-11-14T08:00:00.000Z')
  })

  it('is correct in summer', () => {
    expect(toParisInstant('2026-07-14', '09:00').toISOString()).toBe('2026-07-14T07:00:00.000Z')
  })

  it('treats a missing time as midnight, for all-day events', () => {
    expect(toParisInstant('2026-11-14', '').toISOString()).toBe('2026-11-13T23:00:00.000Z')
  })
})
