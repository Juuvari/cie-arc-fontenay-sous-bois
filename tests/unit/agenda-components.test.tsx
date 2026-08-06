import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Agenda } from '@/components/agenda/Agenda'
import { EventList } from '@/components/agenda/EventList'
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
    // link would 404. Rendered on its own — not inside <Agenda>, whose
    // toolbar always contributes its own anchors and would make this
    // assertion pass or fail for reasons unrelated to the occurrence.
    const html = renderToStaticMarkup(<EventList entries={[training]} />)
    expect(html).toContain('Entraînement adultes')
    expect(html).not.toContain('<a')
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
    // concours starts 2026-09-12, training starts 2026-09-15. Splitting on
    // `<td` isolates each day cell's own markup, so this checks not just
    // that both titles appear somewhere, but that each lands on its own
    // day and not the other's — a mutation that dumped every entry into
    // the first cell would still pass a plain toContain check.
    const html = render({ view: 'grille' })
    const cells = html.split('<td')
    const day12 = cells.find((cell) => cell.includes('>12<'))
    const day15 = cells.find((cell) => cell.includes('>15<'))

    expect(day12).toBeDefined()
    expect(day15).toBeDefined()
    expect(day12).toContain('Concours en salle')
    expect(day12).not.toContain('Entraînement adultes')
    expect(day15).toContain('Entraînement adultes')
    expect(day15).not.toContain('Concours en salle')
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
