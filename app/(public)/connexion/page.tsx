'use client'

import { useActionState } from 'react'
import Link from 'next/link'
import { signIn } from './actions'

const initialState: { error?: string } = {}

export default function LoginPage() {
  const [state, formAction, pending] = useActionState(
    async (_prev: typeof initialState, formData: FormData) =>
      (await signIn(formData)) ?? {},
    initialState,
  )

  return (
    <div className="mx-auto max-w-sm py-16">
      <h1 className="mb-8 text-3xl">Connexion</h1>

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

        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Mot de passe</span>
          <input
            type="password"
            name="password"
            required
            autoComplete="current-password"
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
          {pending ? 'Connexion…' : 'Se connecter'}
        </button>
      </form>

      <div className="mt-6 flex flex-col gap-2 text-sm">
        <Link href="/inscription" className="text-secondaire hover:text-sauge">
          Pas encore de compte ? Demander un accès
        </Link>
        <Link href="/mot-de-passe/reinitialisation" className="text-secondaire hover:text-sauge">
          Mot de passe oublié ?
        </Link>
      </div>
    </div>
  )
}
