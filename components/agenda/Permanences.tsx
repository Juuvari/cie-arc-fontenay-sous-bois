import { formatSessionDate, SLOT_LABELS } from '@/lib/sessions'
import type { RosterSession } from '@/lib/rosters'
import { joinSession, leaveSession } from '@/app/(public)/(vie-de-la-compagnie)/agenda/roster-actions'

/**
 * The members-only roster beneath an event.
 *
 * Renders nothing when there is nothing to render — an event with no
 * sessions, or a caller who received an empty list because RLS refused
 * them. A visitor is not told a roster exists.
 */
export function Permanences({
  sessions,
  viewerId,
  eventSlug,
  unavailable = false,
}: {
  sessions: RosterSession[]
  viewerId: string | null
  eventSlug: string
  unavailable?: boolean
}) {
  if (!viewerId) return null
  if (!unavailable && sessions.length === 0) return null

  return (
    <section className="mt-10" aria-labelledby="permanences">
      <h2 id="permanences" className="mt-0 mb-2 text-2xl">
        Permanences
      </h2>

      {unavailable ? (
        <p className="text-secondaire">Les permanences sont momentanément indisponibles.</p>
      ) : (
        <>
          <p className="mb-6 text-secondaire">
            Inscrivez-vous aux demi-journées où vous êtes disponible.
          </p>

          <ul className="list-none space-y-2 pl-0 [&>li]:mb-0">
            {sessions.map((session) => {
              const signedUp = session.memberIds.includes(viewerId)
              const short = session.memberIds.length < session.target
              const count = session.memberIds.length
              const inscritLabel = count <= 1 ? 'inscrit' : 'inscrits'

              return (
                <li
                  key={session.id}
                  className="rounded-sm bg-parchemin-2 p-4 sm:flex sm:items-start sm:justify-between sm:gap-4"
                >
                  <div>
                    <p className="font-semibold text-foret">
                      {formatSessionDate(session.sessionDate)} — {SLOT_LABELS[session.slot]}
                    </p>

                    {session.note && <p className="mt-1 text-secondaire">{session.note}</p>}

                    <p className="mt-1 text-secondaire">
                      {count} {inscritLabel} sur {session.target}
                      {session.memberNames.length > 0 && ` — ${session.memberNames.join(', ')}`}
                    </p>

                    {/* In words, not by colour: a state communicated only by
                        colour is communicated to some readers and not others. */}
                    {short && (
                      <p className="label-caps mt-1 text-sauge">Il manque du monde</p>
                    )}

                    {/* Un-ticking "Ouvert au public" does not remove
                        existing registrants — the members staffing this
                        half-day still need to know visiting archers are
                        coming. Gating on publicRegistration alone hid that
                        exact information the moment a board member closed
                        the session, the same defect f97277f fixed on the
                        admin screen; this is that fix's member-facing twin. */}
                    {(session.publicRegistration || session.registrationCount > 0) && (
                      <p className="mt-1 text-secondaire">
                        {session.registrationCount} archer
                        {session.registrationCount > 1 ? 's' : ''} inscrit
                        {session.registrationCount > 1 ? 's' : ''}
                      </p>
                    )}
                  </div>

                  <form
                    action={async (formData) => {
                      'use server'
                      // The {error} result is discarded deliberately: this
                      // form has no client-side script to read it (the
                      // block is a plain server-rendered form, not a
                      // useActionState consumer), and the wrapper exists
                      // only to satisfy the void|Promise<void> shape a
                      // Server Component's <form action> requires. Do not
                      // let that discard hide a real bug — sessionId and
                      // slug are read by name in roster-actions.ts, so
                      // renaming or dropping either hidden input below
                      // silently turns every join/leave into a no-op; the
                      // component test asserts on both field names to
                      // catch exactly that.
                      await (signedUp ? leaveSession : joinSession)(formData)
                    }}
                    className="mt-3 sm:mt-0"
                  >
                    <input type="hidden" name="sessionId" value={session.id} />
                    <input type="hidden" name="slug" value={eventSlug} />
                    <button
                      type="submit"
                      // A 30-session roster has thirty identically-labelled
                      // buttons; without this a screen-reader user hears
                      // "Je m'inscris" thirty times with nothing tying each
                      // to its date. Same shape as RosterEditor.tsx's
                      // `aria-label={`Retirer ${memberName}`}`. The label
                      // text after the em dash is extra, not a replacement —
                      // Playwright's getByRole name match is substring, not
                      // exact, so tests/e2e/permanences.spec.ts's
                      // `{ name: 'Je m’inscris' }` still matches.
                      aria-label={`${signedUp ? 'Me désinscrire' : 'Je m’inscris'} — ${formatSessionDate(session.sessionDate)} ${SLOT_LABELS[session.slot]}`}
                      className="label-caps inline-block rounded-sm border border-foret px-4 py-2 font-semibold text-foret transition-colors hover:bg-foret hover:text-parchemin"
                    >
                      {signedUp ? 'Me désinscrire' : 'Je m’inscris'}
                    </button>
                  </form>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
