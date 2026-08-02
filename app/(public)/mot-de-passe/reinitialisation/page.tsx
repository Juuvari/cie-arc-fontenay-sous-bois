'use client'

import { useActionState } from 'react'
import Link from 'next/link'
import { requestReset } from '../actions'

const initialState: { error?: string; sent?: string } = {}

export default function RequestResetPage() {
  const [state, formAction, pending] = useActionState(
    async (_prev: typeof initialState, formData: FormData) =>
      (await requestReset(formData)) ?? {},
    initialState,
  )

  return (
    <div className="mx-auto max-w-sm py-16">
      <h1 className="mb-4 text-3xl">Mot de passe oublié</h1>

      <p className="mb-8 text-sm leading-relaxed text-secondaire">
        Indiquez votre adresse e-mail. Si un compte existe, vous recevrez un
        lien pour choisir un nouveau mot de passe.
      </p>

      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Adresse e-mail</span>
          <input
            type="email"
            name="email"
            required
            autoComplete="username"
            className="rounded-sm border border-foret/25 px-3 py-2"
          />
        </label>

        {state.error && (
          <p role="alert" className="text-sm text-alerte">
            {state.error}
          </p>
        )}

        {state.sent && (
          <p role="status" className="text-sm text-sauge">
            {state.sent}
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="label-caps rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60"
        >
          {pending ? 'Envoi…' : 'Envoyer le lien'}
        </button>
      </form>

      <div className="mt-6 flex flex-col gap-2 text-sm">
        <Link href="/connexion" className="text-secondaire hover:text-sauge">
          Retour à la connexion
        </Link>
      </div>
    </div>
  )
}
