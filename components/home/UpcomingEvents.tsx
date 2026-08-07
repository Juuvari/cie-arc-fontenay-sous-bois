import Link from 'next/link'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { listUpcomingPublicEvents } from '@/lib/events'
import { formatParisDate, formatParisTime } from '@/lib/paris-time'

/**
 * The next few one-off public events. Series occurrences are deliberately
 * excluded by listUpcomingPublicEvents: training would fill this every week,
 * and the homepage announces what is different about this month, not the
 * weekly routine.
 */
export async function UpcomingEvents() {
  const { events, unavailable } = await listUpcomingPublicEvents(3)

  return (
    <section className="mb-20">
      <SectionHeading kicker="Agenda" title="Prochains événements" />

      {unavailable ? (
        <p className="text-secondaire">L&apos;agenda est momentanément indisponible.</p>
      ) : events.length === 0 ? (
        <p className="text-secondaire">Aucun événement à venir pour le moment.</p>
      ) : (
        <>
          <div className="grid gap-6 md:grid-cols-3">
            {events.map((event) => (
              <Link
                key={event.id}
                href={`/agenda/${event.slug}`}
                className="block rounded-sm border border-foret/20 p-5 hover:border-laiton"
              >
                <span className="label-caps block text-secondaire">{event.categoryLabel}</span>
                <span className="mt-1 block text-foret">{event.title}</span>
                <span className="mt-1 block text-sm text-secondaire">
                  {formatParisDate(event.startsAt)}
                  {!event.allDay && ` — ${formatParisTime(event.startsAt)}`}
                  {event.place && ` — ${event.place}`}
                </span>
              </Link>
            ))}
          </div>
          <Link
            href="/agenda"
            className="label-caps mt-6 inline-block text-foret transition-colors hover:text-sauge"
          >
            Tout l&apos;agenda →
          </Link>
        </>
      )}
    </section>
  )
}
