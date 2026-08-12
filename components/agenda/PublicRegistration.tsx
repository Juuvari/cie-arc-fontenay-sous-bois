'use client'

import { useActionState } from 'react'
import { formatSessionDate, SLOT_LABELS } from '@/lib/sessions'
import type { PublicSession } from '@/lib/public-sessions'
import { registerForSession } from '@/app/(public)/(vie-de-la-compagnie)/agenda/registration-actions'

type FormState = { error?: string; confirmed?: string }

/**
 * A client component because each form needs its own result message, and a
 * server component cannot read a server action's return value. Same pattern
 * as components/admin/RosterEditor.tsx and components/contact/ContactForm.tsx.
 */
function RegistrationForm({
  session,
  eventSlug,
  eventTitle,
}: {
  session: PublicSession
  eventSlug: string
  eventTitle: string
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => (await registerForSession(formData)) ?? {},
    {},
  )

  if (state.confirmed) {
    return <p className="mt-3 text-foret">{state.confirmed}</p>
  }

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-3">
      <input type="hidden" name="sessionId" value={session.id} />
      <input type="hidden" name="slug" value={eventSlug} />
      <input type="hidden" name="sessionDate" value={session.sessionDate} />
      <input type="hidden" name="slot" value={session.slot} />
      <input type="hidden" name="eventTitle" value={eventTitle} />

      {/* Honeypot: hidden from sighted and keyboard users, present in the
          DOM for automated form-fillers. Left blank by a human. */}
      <div className="h-0 w-0 overflow-hidden" aria-hidden="true">
        <label htmlFor={`site-${session.id}`}>Ne pas remplir ce champ</label>
        <input type="text" id={`site-${session.id}`} name="site" tabIndex={-1} autoComplete="off" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Prénom</span>
          <input
            name="firstName"
            type="text"
            required
            maxLength={120}
            className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Nom</span>
          <input
            name="lastName"
            type="text"
            required
            maxLength={120}
            className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Adresse e-mail</span>
          <input
            name="email"
            type="email"
            required
            maxLength={120}
            className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Téléphone</span>
          <input
            name="phone"
            type="tel"
            required
            maxLength={120}
            className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
          />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="label-caps text-foret">Compagnie / club</span>
          <input
            name="club"
            type="text"
            required
            maxLength={120}
            className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
          />
        </label>
      </div>

      <button
        type="submit"
        disabled={pending}
        className="label-caps inline-block self-start rounded-sm border border-foret px-4 py-2 font-semibold text-foret transition-colors hover:bg-foret hover:text-parchemin"
      >
        {pending ? 'Envoi…' : 'Je m’inscris'}
      </button>

      {state.error && (
        <p role="alert" className="text-alerte">
          {state.error}
        </p>
      )}
    </form>
  )
}

/**
 * Renders nothing when no session is open to the public — so an event whose
 * permanences are internal (the club's range gardening, for instance) is
 * untouched by this cycle.
 */
export function PublicRegistration({
  sessions,
  eventSlug,
  eventTitle,
}: {
  sessions: PublicSession[]
  eventSlug: string
  eventTitle: string
}) {
  if (sessions.length === 0) return null

  return (
    <section className="mt-10" aria-labelledby="inscription">
      <h2 id="inscription" className="mt-0 mb-2 text-2xl">
        Inscription
      </h2>
      <p className="mb-6 text-secondaire">
        Archers d’autres compagnies : inscrivez-vous à une demi-journée.
      </p>

      <ul className="list-none space-y-4 pl-0 [&>li]:mb-0">
        {sessions.map((session) => {
          const full = session.placesRestantes <= 0

          return (
            <li key={session.id} className="rounded-sm bg-parchemin-2 p-4">
              <p className="font-semibold text-foret">
                {formatSessionDate(session.sessionDate)} — {SLOT_LABELS[session.slot]}
              </p>

              {session.note && <p className="mt-1 text-secondaire">{session.note}</p>}

              <p className="mt-1 text-secondaire">
                {full
                  ? 'Complet'
                  : `${session.placesRestantes} place${session.placesRestantes > 1 ? 's' : ''} restante${session.placesRestantes > 1 ? 's' : ''}`}
              </p>

              {!full && (
                <RegistrationForm
                  session={session}
                  eventSlug={eventSlug}
                  eventTitle={eventTitle}
                />
              )}
            </li>
          )
        })}
      </ul>

      <p className="mt-4 text-secondaire">
        Vos coordonnées servent uniquement à l’organisation de cet événement et
        sont supprimées après celui-ci.
      </p>
    </section>
  )
}
