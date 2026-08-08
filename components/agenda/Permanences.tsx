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
}: {
  sessions: RosterSession[]
  viewerId: string | null
  eventSlug: string
}) {
  if (sessions.length === 0 || !viewerId) return null

  return (
    <section className="mt-10" aria-labelledby="permanences">
      <h2 id="permanences" className="mb-2 text-2xl">
        Permanences
      </h2>
      <p className="mb-6 text-secondaire">
        Inscrivez-vous sur les demi-journées où vous pouvez être présent.
      </p>

      <ul className="not-prose space-y-2">
        {sessions.map((session) => {
          const signedUp = session.memberIds.includes(viewerId)
          const short = session.memberIds.length < session.target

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
                  {session.memberIds.length}/{session.target}
                  {session.memberNames.length > 0 && ` — ${session.memberNames.join(', ')}`}
                </p>

                {/* In words, not by colour: a state communicated only by
                    colour is communicated to some readers and not others. */}
                {short && (
                  <p className="label-caps mt-1 text-sauge">Il manque du monde</p>
                )}
              </div>

              <form
                action={async (formData) => {
                  'use server'
                  await (signedUp ? leaveSession : joinSession)(formData)
                }}
                className="mt-3 sm:mt-0"
              >
                <input type="hidden" name="sessionId" value={session.id} />
                <input type="hidden" name="slug" value={eventSlug} />
                <button
                  type="submit"
                  className="label-caps inline-block rounded-sm border border-foret px-4 py-2 font-semibold text-foret transition-colors hover:bg-foret hover:text-parchemin"
                >
                  {signedUp ? 'Me désinscrire' : 'Je m’inscris'}
                </button>
              </form>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
