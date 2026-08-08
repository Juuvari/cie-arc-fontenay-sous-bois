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
  excerpt: 'Tir à 18 mètres, ouvert aux archers licenciés.',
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
  excerpt: '',
  categorySlug: 'entrainement',
  categoryLabel: 'Entraînement',
  place: 'Gymnase Joliot-Curie',
  startsAt: new Date('2026-09-15T16:00:00Z'),
  endsAt: new Date('2026-09-15T18:30:00Z'),
  allDay: false,
}

// Mirrors the club's prix général: starts 15 May 2027, runs through 15 June
// 2027. Used to prove F1's placement fix — the grid must place it in *both*
// months' grids (on its own start day in May, on the 1st in June), not just
// the month it starts in.
const spanning: AgendaEntry = {
  ...concours,
  id: 'e3',
  slug: 'prix-general-2027',
  title: 'Prix général',
  excerpt: 'Compétition générale sur plusieurs jours.',
  startsAt: new Date('2027-05-15T08:00:00Z'),
  endsAt: new Date('2027-06-15T18:00:00Z'),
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
      open={null}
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

  it('places a multi-month entry on its own start day in the month it starts', () => {
    const html = render({ view: 'grille', entries: [spanning], year: 2027, month: 5 })
    const cells = html.split('<td')
    const day15 = cells.find((cell) => cell.includes('>15<'))
    expect(day15).toBeDefined()
    expect(day15).toContain('Prix général')
  })

  it('places a multi-month entry on the 1st of a later month it merely runs through', () => {
    // The event started in May and is still running in June — it must not
    // be dropped from June's grid, and it must land on the 1st (the first
    // day of its span inside June), not on the 15th (its actual start day,
    // which isn't in June at all) and not repeated across every cell.
    const html = render({ view: 'grille', entries: [spanning], year: 2027, month: 6 })
    const cells = html.split('<td')
    const day1 = cells.find((cell) => cell.includes('>1<'))
    const day15 = cells.find((cell) => cell.includes('>15<'))
    expect(day1).toBeDefined()
    expect(day1).toContain('Prix général')
    expect(day15).not.toContain('Prix général')
    // Not dumped into every cell either.
    expect(html.split('Prix général')).toHaveLength(2)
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

describe('the calendar band', () => {
  const gridProps = { view: 'grille' as const, year: 2026, month: 9 }

  it('renders no band when nothing is open', () => {
    const html = render({ ...gridProps, entries: [concours], open: null })
    expect(html).not.toContain('colSpan')
    expect(html).not.toContain('colspan')
    expect(html).not.toContain('Fermer')
  })

  it('renders the band with the event’s summary when its slug is open', () => {
    const html = render({ ...gridProps, entries: [concours], open: concours.slug })
    // React's server renderer emits the JSX prop's own casing (colSpan) for
    // this attribute rather than lowercasing it to HTML's `colspan` — HTML
    // parsing is case-insensitive, so this is what <td colSpan={7}> actually
    // produces. Confirmed directly against react-dom/server (19.2.4).
    expect(html).toContain('colSpan="7"')
    expect(html).toContain(concours.excerpt)
    expect(html).toContain('Fermer')
    expect(html).toContain(`/agenda/${concours.slug}`)
  })

  it('renders no band for a slug that is not among this month’s entries', () => {
    const html = render({ ...gridProps, entries: [concours], open: 'un-evenement-inexistant' })
    expect(html).not.toContain('colspan="7"')
    expect(html).not.toContain('Fermer')
  })

  it('never opens a band for an occurrence, which has no slug', () => {
    const html = render({ ...gridProps, entries: [training], open: null })
    expect(html).not.toContain('colspan="7"')
    // An occurrence's title is not a link at all.
    expect(html).not.toContain(`>${training.title}</a>`)
  })

  // The F1 case again, one level up: placementKey puts the prix général on
  // 1 June when June is displayed, and the band must split at the week
  // holding 1 June. A band derived from the event's true start date (15 May)
  // would find no matching cell in June's grid and render nothing at all.
  it('opens the band in the second month of a multi-month event', () => {
    const html = render({
      view: 'grille',
      year: 2027,
      month: 6,
      entries: [spanning],
      open: spanning.slug,
    })
    expect(html).toContain('colSpan="7"')
    expect(html).toContain(spanning.title)
  })

  it('truncates entry titles so a long one cannot widen its column', () => {
    const html = render({ ...gridProps, entries: [concours], open: null })
    expect(html).toContain('truncate')
  })

  it('keeps the list view linking straight to the event page', () => {
    const html = render({ view: 'liste', year: 2026, month: 9, entries: [concours], open: null })
    expect(html).toContain(`/agenda/${concours.slug}`)
    expect(html).not.toContain('ouvert=')
  })

  it('preserves mois and vue in the toggle link', () => {
    const html = render({ ...gridProps, entries: [concours], open: null })
    expect(html).toContain('vue=grille')
    expect(html).toContain('mois=2026-09')
    expect(html).toContain(`ouvert=${concours.slug}`)
  })

  it('drops ouvert from the month navigation links', () => {
    const html = render({ ...gridProps, entries: [concours], open: concours.slug })
    // The previous/next month links must not carry an event that is not in
    // that month.
    expect(html).toContain('mois=2026-08')
    expect(html).not.toContain(`mois=2026-08&ouvert=`)
    expect(html).not.toContain(`mois=2026-10&ouvert=`)
  })

  it('builds toggle links against the members’ agenda base path', () => {
    const html = render({
      ...gridProps,
      entries: [concours],
      open: null,
      basePath: '/espace-membres/agenda',
    })
    expect(html).toContain('/espace-membres/agenda?vue=grille')
  })
})
