'use client'

import { useActionState } from 'react'
import { deleteEvent } from '@/app/admin/agenda/actions'

type FormState = { error?: string }

/**
 * Deliberately its own top-level `<form>`, a sibling of EventEditor's form
 * rather than nested inside it. A <form> inside a <form> is invalid HTML —
 * the parser drops the inner start tag, so the button silently submits the
 * *outer* (save) form instead, and on a hard load the mismatch between what
 * the server sent and what the browser parsed throws a hydration error.
 * Found by review; see task-6-report.md.
 */
export function DeleteEventButton({ id, title }: { id: string; title: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await deleteEvent(formData)
      return result ?? {}
    },
    {},
  )

  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="label-caps text-secondaire hover:text-foret disabled:opacity-60"
        // Cycle 1 shipped a one-click destructive "Refuser" on the member
        // screen and it was a review finding. Naming the target is the
        // difference between a confirmation and a speed bump.
        //
        // event_sessions references events with `on delete cascade`
        // (0010_session_rosters.sql), and both session_signups AND
        // session_registrations cascade from there (0011_external_registration.sql)
        // — so deleting an event also destroys every permanence, every
        // member's signup, AND every visiting archer's registration (name,
        // email, phone, club) beneath it. The confirm must say so: this
        // dialog is also the club's documented retention mechanism
        // (docs/HANDOFF.md, "How long may a visiting archer's ... be kept?"),
        // so the one person deciding to run it must know who it affects.
        // Same rule RosterEditor.tsx already follows for a single session.
        onClick={(e) => {
          if (
            !confirm(
              `Supprimer définitivement « ${title} » ? Cela supprime aussi ses permanences, les inscriptions des membres et les inscriptions des archers visiteurs.`,
            )
          )
            e.preventDefault()
        }}
      >
        {pending ? 'Suppression…' : 'Supprimer'}
      </button>
      {state.error && <p role="alert" className="text-sm text-alerte">{state.error}</p>}
    </form>
  )
}
