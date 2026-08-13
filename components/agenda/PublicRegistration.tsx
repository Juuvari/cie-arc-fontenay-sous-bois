'use client'

import { useActionState } from 'react'
import Link from 'next/link'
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
  dateHeadingId,
  full,
}: {
  session: PublicSession
  eventSlug: string
  dateHeadingId: string
  full: boolean
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => (await registerForSession(formData)) ?? {},
    {},
  )

  const when = `${formatSessionDate(session.sessionDate)} ${SLOT_LABELS[session.slot]}`

  if (state.confirmed) {
    // role="status" so a screen reader announces it: the form it replaces
    // (including the button that had focus) is gone, and without this the
    // confirmation — the higher-stakes message, the one that says a place
    // is held — is the one message on this page that goes unannounced,
    // while the error path below already gets role="alert". Same fix
    // ContactForm.tsx applies to its own success message.
    return (
      <p role="status" className="mt-3 text-foret">
        {state.confirmed}
      </p>
    )
  }

  // The archer who takes the last place must still see her own confirmation
  // above. Her successful submit calls revalidatePath, the server re-renders
  // with placesRestantes at 0, and `full` flips true on THIS component's own
  // next render — but state.confirmed is client state inside this same
  // component instance, so the check above already returned before we get
  // here. This branch only ever fires for a caller who never held a
  // confirmation to begin with: a late visitor loading an already-full
  // session, or a session closed/deleted between this page's render and her
  // submit. The parent's own "Complet" line already says so; this component
  // has nothing to add for her.
  if (full) return null

  return (
    <form
      action={formAction}
      aria-labelledby={dateHeadingId}
      className="mt-3 flex flex-col gap-3"
    >
      <input type="hidden" name="sessionId" value={session.id} />
      <input type="hidden" name="slug" value={eventSlug} />
      {/* slot is still read by registerForSession, as an early shape check —
          but sessionDate and eventTitle are not: registerForSession reads
          the confirmation's date, slot and event title from the database
          row under its own lock, never from the form. Sending them here
          would be dead weight inviting a future maintainer to wire a
          client-supplied copy back into a message, reintroducing the
          staleness bug that lock exists to prevent. */}
      <input type="hidden" name="slot" value={session.slot} />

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
        // A page with several open half-days renders several identically
        // captioned buttons ("Je m'inscris"); without a per-session label a
        // screen-reader user hears the same phrase repeatedly with nothing
        // tying it to a date. Same fix, same shape, as Permanences.tsx's
        // aria-label on its own join/leave button.
        aria-label={`Je m’inscris — ${when}`}
        className="label-caps inline-block self-start rounded-sm border border-foret px-4 py-2 font-semibold text-foret transition-colors hover:bg-foret hover:text-parchemin disabled:opacity-60"
      >
        {pending ? 'Envoi…' : 'Je m’inscris'}
      </button>

      {state.error && (
        <p role="alert" className="text-sm text-alerte">
          {state.error}
        </p>
      )}
    </form>
  )
}

/**
 * Renders nothing when no session is open to the public and nothing has
 * gone wrong — so an event whose permanences are internal (the club's range
 * gardening, for instance) is untouched by this cycle. An outage while
 * fetching is a distinct state (`unavailable`): it must not read as "there
 * is nothing here", the same distinction Permanences.tsx draws for members.
 */
export function PublicRegistration({
  sessions,
  eventSlug,
  unavailable = false,
}: {
  sessions: PublicSession[]
  eventSlug: string
  unavailable?: boolean
}) {
  if (!unavailable && sessions.length === 0) return null

  return (
    <section className="mt-10" aria-labelledby="inscription">
      <h2 id="inscription" className="mt-0 mb-2 text-2xl">
        Inscription
      </h2>

      {unavailable ? (
        <p className="text-secondaire">Les inscriptions sont momentanément indisponibles.</p>
      ) : (
        <>
          <p className="mb-6 text-secondaire">
            Archers d’autres compagnies : inscrivez-vous à une demi-journée.
          </p>

          <ul className="list-none space-y-4 pl-0 [&>li]:mb-0">
            {sessions.map((session) => {
              const full = session.placesRestantes <= 0
              const dateHeadingId = `inscription-date-${session.id}`

              return (
                <li key={session.id} className="rounded-sm bg-parchemin-2 p-4">
                  <p id={dateHeadingId} className="font-semibold text-foret">
                    {formatSessionDate(session.sessionDate)} — {SLOT_LABELS[session.slot]}
                  </p>

                  {session.note && <p className="mt-1 text-secondaire">{session.note}</p>}

                  <p className="mt-1 text-secondaire">
                    {full
                      ? 'Complet'
                      : `${session.placesRestantes} place${session.placesRestantes > 1 ? 's' : ''} restante${session.placesRestantes > 1 ? 's' : ''}`}
                  </p>

                  {/* Mounted unconditionally, `full` and all: this is a
                      client component, and its useActionState result — a
                      held confirmation — lives in ITS OWN instance, not the
                      server-rendered `full` prop. Unmounting it on `full`
                      (the previous shape) tore down that state the instant
                      the very submit that earned it flipped the parent's
                      re-render to "complet" — the archer who took the last
                      place lost her own confirmation. See item 1 of the
                      final review and tests/e2e/inscription-externe-derniere-place.spec.ts. */}
                  <RegistrationForm
                    session={session}
                    eventSlug={eventSlug}
                    dateHeadingId={dateHeadingId}
                    full={full}
                  />
                </li>
              )
            })}
          </ul>

          <p className="mt-4 text-secondaire">
            Vos coordonnées ne servent qu’à l’organisation de cet événement. Pour
            les faire supprimer,{' '}
            <Link href="/contacts" className="underline">
              écrivez-nous
            </Link>
            .
          </p>
        </>
      )}
    </section>
  )
}
