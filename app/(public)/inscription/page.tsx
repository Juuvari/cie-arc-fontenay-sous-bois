'use client'

import { useActionState } from 'react'
import Link from 'next/link'
import { signUp } from './actions'
import { GoogleButton } from '@/components/auth/GoogleButton'

const initialState: { error?: string } = {}

export default function SignUpPage() {
  const [state, formAction, pending] = useActionState(
    async (_prev: typeof initialState, formData: FormData) =>
      (await signUp(formData)) ?? {},
    initialState,
  )

  return (
    <div className="mx-auto max-w-sm py-16">
      <h1 className="mb-4 text-3xl">Demander un accès</h1>

      <p className="mb-8 text-sm leading-relaxed text-secondaire">
        Créez votre compte avec une adresse e-mail et un mot de passe. L&apos;accès
        est ensuite accordé par la compagnie, après vérification — comptez
        quelques jours. Vous serez invité·e à vous présenter à l&apos;étape
        suivante.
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

        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Mot de passe</span>
          <input
            type="password"
            name="password"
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
          {pending ? 'Envoi…' : 'Demander un accès'}
        </button>
      </form>

      <div className="mt-4">
        <GoogleButton label="Continuer avec Google" />
      </div>

      <div className="mt-6 flex flex-col gap-2 text-sm">
        <Link href="/connexion" className="text-secondaire hover:text-sauge">
          Déjà un compte ? Se connecter
        </Link>
      </div>
    </div>
  )
}
