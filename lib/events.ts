import { cache } from 'react'
import { createServerClient } from '@/lib/supabase/server'
import { expandSeries, type EventSeries } from '@/lib/recurrence'
import type { TipTapDoc } from '@/lib/tiptap/render'

/** A single thing to draw on the agenda: a real event, or one occurrence of a rule. */
export type AgendaEntry = {
  kind: 'event' | 'occurrence'
  id: string
  /** null for an occurrence — a single training session is not linkable. */
  slug: string | null
  title: string
  /** '' for an occurrence: a generated session has no description. */
  excerpt: string
  categorySlug: string
  categoryLabel: string
  place: string
  startsAt: Date
  endsAt: Date | null
  allDay: boolean
}

export type EventDetail = {
  id: string
  slug: string
  title: string
  excerpt: string
  content: TipTapDoc
  categoryLabel: string
  place: string
  startsAt: Date
  endsAt: Date | null
  allDay: boolean
}

const EVENT_COLUMNS =
  'id, slug, title, excerpt, place, starts_at, ends_at, all_day, category_slug, event_categories(label)'

const SERIES_COLUMNS =
  'id, title, place, weekday, starts_time, ends_time, season_start, season_end, category_slug, event_categories(label)'

/**
 * Which rungs of the ladder a surface asks for.
 *
 * This is narrowing, not access control. RLS is the ceiling and remains the
 * only thing that decides what the database will hand over; this only says
 * which of the permitted rows a given page wants to draw, so that the public
 * agenda shows the same thing to a signed-in member as to a stranger.
 * Widening this can never reveal a row RLS forbids.
 */
export type Scope = 'public' | 'membre'

const VISIBILITIES: Record<Scope, string[]> = {
  public: ['public'],
  membre: ['public', 'membres'],
}

const labelOf = (row: { event_categories: unknown }) =>
  (row.event_categories as { label: string } | null)?.label ?? ''

export async function listAgenda(
  from: Date,
  to: Date,
  scope: Scope,
): Promise<{ entries: AgendaEntry[]; unavailable: boolean }> {
  const supabase = await createServerClient()
  const visibilities = VISIBILITIES[scope]

  // Overlap, not start time: the prix général runs several weeks, and a
  // multi-week event that only ever matched on `starts_at` would vanish
  // from every month after the one it begins in while it is still running.
  // An event with no `ends_at` is a point in time, so it overlaps only if
  // its start falls in the window — that is the second branch of the `or`.
  const [eventsResult, seriesResult] = await Promise.all([
    supabase
      .from('events')
      .select(EVENT_COLUMNS)
      .in('visibility', visibilities)
      .lt('starts_at', to.toISOString())
      .or(
        `ends_at.gte.${from.toISOString()},and(ends_at.is.null,starts_at.gte.${from.toISOString()})`,
      )
      .order('starts_at'),
    supabase
      .from('event_series')
      .select(`${SERIES_COLUMNS}, event_series_exceptions(cancelled_on)`)
      .in('visibility', visibilities)
      .lte('season_start', to.toISOString().slice(0, 10))
      .gte('season_end', from.toISOString().slice(0, 10)),
  ])

  if (eventsResult.error || seriesResult.error) {
    // Per spec §9: a database outage must not take the page down, and must
    // be distinguishable from a genuinely empty month.
    console.error('listAgenda: query failed', eventsResult.error ?? seriesResult.error)
    return { entries: [], unavailable: true }
  }

  const entries: AgendaEntry[] = (eventsResult.data ?? []).map((row) => ({
    kind: 'event',
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    categorySlug: row.category_slug,
    categoryLabel: labelOf(row),
    place: row.place,
    startsAt: new Date(row.starts_at),
    endsAt: row.ends_at ? new Date(row.ends_at) : null,
    allDay: row.all_day,
  }))

  for (const row of seriesResult.data ?? []) {
    const series: EventSeries = {
      id: row.id,
      title: row.title,
      categorySlug: row.category_slug,
      categoryLabel: labelOf(row),
      place: row.place,
      weekday: row.weekday,
      startsTime: row.starts_time,
      endsTime: row.ends_time,
      seasonStart: row.season_start,
      seasonEnd: row.season_end,
    }
    const cancelled = (
      (row.event_series_exceptions as { cancelled_on: string }[] | null) ?? []
    ).map((e) => e.cancelled_on)

    for (const occurrence of expandSeries(series, cancelled, from, to)) {
      entries.push({
        kind: 'occurrence',
        id: `${occurrence.seriesId}-${occurrence.startsAt.toISOString()}`,
        slug: null,
        title: occurrence.title,
        excerpt: '',
        categorySlug: occurrence.categorySlug,
        categoryLabel: occurrence.categoryLabel,
        place: occurrence.place,
        startsAt: occurrence.startsAt,
        endsAt: occurrence.endsAt,
        allDay: false,
      })
    }
  }

  entries.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
  return { entries, unavailable: false }
}

/**
 * The detail page's read. No visibility filter at all: this is the one
 * surface whose answer depends on who is asking, so RLS alone decides, and
 * a caller who may not see the event gets null and therefore a 404.
 *
 * cache() because generateMetadata and the page component both call this
 * with the same slug during one request.
 */
export const getEvent = cache(async (slug: string): Promise<EventDetail | null> => {
  const supabase = await createServerClient()

  const { data, error } = await supabase
    .from('events')
    .select(`${EVENT_COLUMNS}, content`)
    .eq('slug', slug)
    .maybeSingle()

  if (error) {
    // Distinct from "no such event": a query failure must not 404 an outage.
    console.error(`getEvent: query failed for slug "${slug}"`, error)
    throw new Error('Impossible de charger cet événement.')
  }

  if (!data) return null

  return {
    id: data.id,
    slug: data.slug,
    title: data.title,
    excerpt: data.excerpt,
    content: data.content as unknown as TipTapDoc,
    categoryLabel: labelOf(data),
    place: data.place,
    startsAt: new Date(data.starts_at),
    endsAt: data.ends_at ? new Date(data.ends_at) : null,
    allDay: data.all_day,
  }
})

/**
 * The homepage's read: the next few one-off public events.
 *
 * Series occurrences are deliberately excluded. Training would fill this
 * every week, and the homepage announces what is different about this month,
 * not the weekly routine.
 */
export async function listUpcomingPublicEvents(
  limit = 3,
): Promise<{ events: AgendaEntry[]; unavailable: boolean }> {
  const supabase = await createServerClient()
  const now = new Date().toISOString()

  // Currently-running, not just not-yet-started: the prix général runs
  // several weeks, and a filter on `starts_at` alone would drop it from the
  // homepage for the whole time guests are actually arriving and shooting.
  // An event with no `ends_at` is a point in time, so it counts as upcoming
  // only if its start is still ahead — that is the second branch of the `or`.
  const { data, error } = await supabase
    .from('events')
    .select(EVENT_COLUMNS)
    // .in(), not .eq('visibility', 'public'): the same VISIBILITIES map
    // listAgenda uses, so "what counts as public" has one definition, not
    // two that can drift apart.
    .in('visibility', VISIBILITIES.public)
    .or(`ends_at.gte.${now},and(ends_at.is.null,starts_at.gte.${now})`)
    .order('starts_at')
    // A negative limit is a caller bug, not a database outage: PostgREST
    // rejects it with PGRST103, which would otherwise show the
    // "indisponible" banner for a problem that isn't the database's.
    .limit(Math.max(0, limit))

  if (error) {
    console.error('listUpcomingPublicEvents: query failed', error)
    return { events: [], unavailable: true }
  }

  return {
    events: (data ?? []).map((row) => ({
      kind: 'event' as const,
      id: row.id,
      slug: row.slug,
      title: row.title,
      excerpt: row.excerpt,
      categorySlug: row.category_slug,
      categoryLabel: labelOf(row),
      place: row.place,
      startsAt: new Date(row.starts_at),
      endsAt: row.ends_at ? new Date(row.ends_at) : null,
      allDay: row.all_day,
    })),
    unavailable: false,
  }
}
