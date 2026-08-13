'use client'

import { useActionState } from 'react'
import { deleteRegistration } from '@/app/admin/agenda/permanences-actions'
import { formatParisDate } from '@/lib/paris-time'

export type Registrant = {
  id: string
  firstName: string
  lastName: string
  email: string
  phone: string
  club: string
  createdAt: string
}

type FormState = { error?: string | null }

function RemoveRegistrantForm({
  registrant,
  eventId,
  eventSlug,
}: {
  registrant: Registrant
  eventId: string
  eventSlug: string
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => (await deleteRegistration(formData)) ?? {},
    {},
  )

  return (
    <form action={formAction} className="inline">
      <input type="hidden" name="registrationId" value={registrant.id} />
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="slug" value={eventSlug} />
      <button
        type="submit"
        disabled={pending}
        aria-label={`Retirer ${registrant.firstName} ${registrant.lastName}`}
        className="text-sauge disabled:opacity-60"
      >
        ×
      </button>
      {state.error && (
        <span role="alert" className="text-alerte">
          {state.error}
        </span>
      )}
    </form>
  )
}

export function RegistrantList({
  registrants,
  eventId,
  eventSlug,
}: {
  // null means "list_session_registrations failed for this session" — a
  // distinct state from a genuinely empty list. Collapsing the two used to
  // print "Aucune inscription externe." directly beneath a line reading
  // "Inscriptions externes — 3/12" from the count query, which had
  // succeeded: the board saw a self-contradicting card and reasonably
  // concluded three registrations were lost. See item 4 of the final review.
  registrants: Registrant[] | null
  eventId: string
  eventSlug: string
}) {
  if (registrants === null) {
    return <p className="mt-2 text-secondaire">Liste momentanément indisponible.</p>
  }

  if (registrants.length === 0) {
    return <p className="mt-2 text-secondaire">Aucune inscription externe.</p>
  }

  return (
    <ul className="mt-2 list-none space-y-1 pl-0">
      {registrants.map((registrant) => (
        <li key={registrant.id}>
          {registrant.firstName} {registrant.lastName} — {registrant.club} —{' '}
          {registrant.email} — {registrant.phone}
          {/* createdAt is a genuine instant (when the form was submitted),
              not a session date — lib/paris-time.ts, not lib/sessions.ts.
              Shown because list order alone stops conveying "who registered
              first" once the board has scrolled past the top of a long
              list. */}
          {' — inscription du '}
          {formatParisDate(new Date(registrant.createdAt))}{' '}
          <RemoveRegistrantForm
            registrant={registrant}
            eventId={eventId}
            eventSlug={eventSlug}
          />
        </li>
      ))}
    </ul>
  )
}
