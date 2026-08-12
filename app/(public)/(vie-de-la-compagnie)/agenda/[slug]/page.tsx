import { notFound } from 'next/navigation'
import { getEvent } from '@/lib/events'
import { loadRoster } from '@/lib/rosters'
import { formatParisWhen } from '@/lib/paris-time'
import { renderTipTap } from '@/lib/tiptap/render'
import { Permanences } from '@/components/agenda/Permanences'
import { loadPublicSessions } from '@/lib/public-sessions'
import { PublicRegistration } from '@/components/agenda/PublicRegistration'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const event = await getEvent(slug)
  if (!event) return { title: 'Événement introuvable' }
  return { title: event.title, description: event.excerpt }
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params

  // The only surface whose answer depends on who is asking. There is no
  // visibility check here and there must not be one: getEvent runs as the
  // caller, RLS decides, and a caller who may not see this event receives
  // null and therefore a 404 — indistinguishable from an event that does
  // not exist, which is the point.
  const event = await getEvent(slug)
  if (!event) notFound()

  // Runs after the 404 check, so an event the caller may not see costs no
  // second query. loadRoster returns an empty list for anyone RLS refuses,
  // and Permanences renders nothing for an empty list — there is no
  // visibility check on this path and there must not be one. Run alongside
  // loadPublicSessions rather than after it: for a signed-in member both
  // calls do real work, and there is no dependency between them.
  const [{ sessions, viewerId, unavailable }, publicSessionsResult] = await Promise.all([
    loadRoster(event.id),
    // Called for everyone, including anonymous visitors: execute on
    // list_public_sessions is granted to anon, and it returns only counts.
    loadPublicSessions(event.id),
  ])

  return (
    <article className="prose-club mx-auto max-w-2xl py-8">
      <span className="label-caps block text-secondaire">{event.categoryLabel}</span>
      <h1 className="mt-2 mb-4 text-3xl">{event.title}</h1>

      <p className="mb-6 text-secondaire">
        {formatParisWhen(event.startsAt, event.endsAt, event.allDay)}
        {event.place && ` — ${event.place}`}
      </p>

      {renderTipTap(event.content)}

      <Permanences
        sessions={sessions}
        viewerId={viewerId}
        eventSlug={event.slug}
        unavailable={unavailable}
      />

      <PublicRegistration
        sessions={publicSessionsResult.sessions}
        eventSlug={event.slug}
        eventTitle={event.title}
        unavailable={publicSessionsResult.unavailable}
      />
    </article>
  )
}
