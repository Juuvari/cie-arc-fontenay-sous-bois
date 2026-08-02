'use client'

import { useState, useTransition } from 'react'
import type { MemberRow } from '@/lib/members'
import { approve, deleteMember } from '@/app/admin/membres/actions'

/**
 * Renders every pending request as its own card. Takes the whole list
 * (rather than one member per instance) and keeps its status/error message
 * at this level, not inside a per-card component: approving a request
 * revalidates /admin/membres and the approved member leaves the `requests`
 * prop on the next server render. A message owned by a per-card component
 * would unmount along with that card before anyone could read it. This
 * component's own identity is stable across that re-render — only the list
 * mapped inside it shrinks — so the confirmation survives to be seen.
 */
export function PendingRequestCard({ requests }: { requests: MemberRow[] }) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)

  function handleApprove(member: MemberRow) {
    setError(null)
    setStatus(null)
    startTransition(async () => {
      const result = await approve(member.id)
      if (result?.error) setError(result.error)
      else setStatus(`${member.displayName} a été approuvé.`)
    })
  }

  // Refuser destroys the applicant's account and their written introduction
  // irrecoverably — the same operation as MemberTable's "Supprimer
  // définitivement", not a lighter one just because it sits on a different
  // card. It gets the identical confirm-and-warn treatment: name the person,
  // require a second click, and report what actually happened.
  function handleRefuse(member: MemberRow) {
    setConfirmingId(null)
    setError(null)
    setStatus(null)
    startTransition(async () => {
      const result = await deleteMember(member.id)
      if (result?.error) setError(result.error)
      else setStatus(`La demande de ${member.displayName} a été refusée et son compte supprimé.`)
    })
  }

  // The empty-list message is rendered *below* the status and error lines,
  // never as an early return above them. Refusing the last pending applicant
  // empties the list, so an early return would unmount the very message the
  // action just set — defeating the reason this component holds the message
  // at list level at all. It matters most in the failure case: deleteMember
  // suspends before it deletes, so a failed delete still removes the row from
  // `requests`, and swallowing the message there would leave the admin
  // reading "Aucune demande en attente." while the applicant sits suspended
  // but not deleted.
  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="text-sm text-alerte">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="text-sm text-sauge">
          {status}
        </p>
      )}

      {requests.length === 0 && (
        <p className="text-secondaire">Aucune demande en attente.</p>
      )}

      {requests.map((member) => (
        <article
          key={member.id}
          className="rounded-sm border border-foret/15 bg-parchemin-2 p-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-serif text-lg text-foret">{member.displayName}</h3>
            <span className="text-sm text-secondaire">{member.email}</span>
          </div>
          <p className="mt-1 text-xs text-secondaire">
            Demande du {new Date(member.createdAt).toLocaleDateString('fr-FR')}
          </p>
          {member.signupMessage && (
            <p className="mt-3 text-sm leading-relaxed text-corps">
              {member.signupMessage}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={isPending}
              onClick={() => handleApprove(member)}
              className="label-caps rounded-sm bg-foret px-5 py-2 font-semibold text-parchemin disabled:opacity-60"
            >
              Approuver
            </button>

            {confirmingId === member.id ? (
              <span className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-corps">
                  {`Refuser définitivement la demande de ${member.displayName} ? Son compte et son introduction seront supprimés.`}
                </span>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleRefuse(member)}
                  className="label-caps rounded-sm border border-alerte px-5 py-2 font-semibold text-alerte disabled:opacity-60"
                >
                  Confirmer
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingId(null)}
                  className="label-caps rounded-sm border border-foret/25 px-5 py-2 font-semibold text-foret"
                >
                  Annuler
                </button>
              </span>
            ) : (
              <button
                type="button"
                disabled={isPending}
                onClick={() => setConfirmingId(member.id)}
                className="label-caps rounded-sm border border-foret/25 px-5 py-2 font-semibold text-foret disabled:opacity-60"
              >
                Refuser
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  )
}
