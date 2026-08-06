import { notFound } from 'next/navigation'
import { getEvent } from '@/lib/events'
import { formatParisDate, formatParisTime } from '@/lib/paris-time'
import { renderTipTap } from '@/lib/tiptap/render'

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

  return (
    <article className="prose-club mx-auto max-w-2xl py-8">
      <span className="label-caps block text-secondaire">{event.categoryLabel}</span>
      <h1 className="mt-2 mb-4 text-3xl">{event.title}</h1>

      <p className="mb-6 text-secondaire">
        {formatParisDate(event.startsAt)}
        {!event.allDay && ` — ${formatParisTime(event.startsAt)}`}
        {!event.allDay && event.endsAt && ` à ${formatParisTime(event.endsAt)}`}
        {event.place && ` — ${event.place}`}
      </p>

      {renderTipTap(event.content)}
    </article>
  )
}
