import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Agenda } from '@/components/agenda/Agenda'
import type { AgendaEntry } from '@/lib/events'

const concours: AgendaEntry = {
  kind: 'event',
  id: 'e1',
  slug: 'concours-en-salle-2026',
  title: 'Concours en salle',
  categorySlug: 'concours',
  categoryLabel: 'Concours',
  place: 'Gymnase Joliot-Curie',
  startsAt: new Date('2026-09-12T08:00:00Z'),
  endsAt: new Date('2026-09-12T16:00:00Z'),
  allDay: false,
}

const training: AgendaEntry = {
  kind: 'occurrence',
  id: 'series-1-2026-09-15',
  slug: null,
  title: 'Entraînement adultes',
  categorySlug: 'entrainement',
  categoryLabel: 'Entraînement',
  place: 'Gymnase Joliot-Curie',
  startsAt: new Date('2026-09-15T16:00:00Z'),
  endsAt: new Date('2026-09-15T18:30:00Z'),
  allDay: false,
}

const allDay: AgendaEntry = {
  ...concours,
  id: 'e2',
  slug: 'saint-sebastien-2027',
  title: 'Saint Sébastien',
  categoryLabel: 'Tradition',
  categorySlug: 'tradition',
  allDay: true,
  endsAt: null,
}

const render = (props: Partial<Parameters<typeof Agenda>[0]> = {}) =>
  renderToStaticMarkup(
    <Agenda
      entries={[concours, training]}
      view="liste"
      year={2026}
      month={9}
      basePath="/agenda"
      {...props}
    />,
  )

describe('Agenda, list view', () => {
  it('shows an event and links to its detail page', () => {
    const html = render()
    expect(html).toContain('Concours en salle')
    expect(html).toContain('/agenda/concours-en-salle-2026')
  })

  it('shows a training occurrence without a link', () => {
    // A single training session is not a linkable thing; rendering one as a
    // link would 404. The toolbar always renders three navigation links
    // (previous month, next month, view switch), so we count anchors rather
    // than asserting none exist — the occurrence itself must add none.
    const html = render({ entries: [training] })
    expect(html).toContain('Entraînement adultes')
    expect(html.match(/<a\b/g) ?? []).toHaveLength(3)
  })

  it('renders times in Paris, not UTC', () => {
    // 08:00Z in September is 10h00 in Paris. A component formatting in the
    // process timezone would print 08h00 in CI and 10h00 locally.
    expect(render()).toContain('10h00')
  })

  it('omits the time for an all-day event', () => {
    const html = render({ entries: [allDay] })
    expect(html).toContain('Saint Sébastien')
    expect(html).not.toContain('h00')
  })

  it('shows the category label, never the slug', () => {
    const html = render()
    expect(html).toContain('Concours')
    expect(html).not.toContain('vie_de_la_compagnie')
    expect(html).not.toContain('entrainement')
  })

  it('says so when the month is empty', () => {
    expect(render({ entries: [] })).toContain('Aucun événement')
  })
})

describe('Agenda, month grid', () => {
  it('renders a table captioned with the month', () => {
    const html = render({ view: 'grille' })
    expect(html).toContain('<table')
    expect(html).toContain('septembre 2026')
  })

  it('places an entry in its own day cell', () => {
    const html = render({ view: 'grille' })
    expect(html).toContain('Concours en salle')
    expect(html).toContain('Entraînement adultes')
  })

  it('offers navigation to the neighbouring months', () => {
    const html = render({ view: 'grille' })
    expect(html).toContain('mois=2026-08')
    expect(html).toContain('mois=2026-10')
  })

  it('keeps the current view when navigating months', () => {
    expect(render({ view: 'grille' })).toContain('vue=grille')
  })
})

describe('Agenda, toolbar', () => {
  it('links to the other view against the given base path', () => {
    const html = render({ basePath: '/espace-membres/agenda' })
    expect(html).toContain('/espace-membres/agenda?')
    expect(html).not.toContain('"/agenda?')
  })
})
