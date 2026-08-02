'use client'

import { useActionState } from 'react'
import { setNewPassword } from '../actions'

const initialState: { error?: string } = {}

export default function SetNewPasswordPage() {
  const [state, formAction, pending] = useActionState(
    async (_prev: typeof initialState, formData: FormData) =>
      (await setNewPassword(formData)) ?? {},
    initialState,
  )

  return (
    <div className="mx-auto max-w-sm py-16">
      <h1 className="mb-8 text-3xl">Nouveau mot de passe</h1>

      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Nouveau mot de passe</span>
          <input
            type="password"
            name="password"
            required
            autoComplete="new-password"
            className="rounded-sm border border-foret/25 px-3 py-2"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Confirmer le mot de passe</span>
          <input
            type="password"
            name="confirmation"
            required
            autoComplete="new-password"
            className="rounded-sm border border-foret/25 px-3 py-2"
          />
        </label>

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
          {pending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </form>
    </div>
  )
}
