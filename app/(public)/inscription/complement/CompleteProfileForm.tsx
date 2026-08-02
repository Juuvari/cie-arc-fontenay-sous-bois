'use client'

import { useActionState } from 'react'
import { completeProfile } from '../actions'

const initialState: { error?: string } = {}

export function CompleteProfileForm() {
  const [state, formAction, pending] = useActionState(
    async (_prev: typeof initialState, formData: FormData) =>
      (await completeProfile(formData)) ?? {},
    initialState,
  )

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="displayName" className="label-caps text-foret">
          Nom complet
        </label>
        <input
          id="displayName"
          type="text"
          name="displayName"
          required
          autoComplete="name"
          className="rounded-sm border border-foret/25 px-3 py-2"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="message" className="label-caps text-foret">
          Présentez-vous
        </label>
        <textarea
          id="message"
          name="message"
          required
          rows={4}
          aria-describedby="message-help"
          className="rounded-sm border border-foret/25 px-3 py-2"
        />
        {/* Helper text is linked via aria-describedby rather than nested
            inside the label, so it augments the accessible description
            without being folded into the field's accessible name. */}
        <span id="message-help" className="text-xs text-secondaire">
          Numéro de licence si vous en avez un, qui vous a fait connaître le
          club, et le créneau d&apos;entraînement que vous comptez rejoindre :
          tout ce qui aide la compagnie à identifier votre demande.
        </span>
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-alerte">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="label-caps rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60"
      >
        {pending ? 'Envoi…' : 'Envoyer ma demande'}
      </button>
    </form>
  )
}
