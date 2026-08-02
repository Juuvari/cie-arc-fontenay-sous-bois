'use client'

import { Suspense, useActionState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { signIn } from './actions'
import { GoogleButton } from '@/components/auth/GoogleButton'

const initialState: { error?: string } = {}

// The parameter is attacker-controllable (anyone can link to
// /connexion?erreur=anything). Only the literal values our own callback
// route sets render a message — mapping arbitrary values to text would let
// a crafted link put chosen content on the club's login page.
function OAuthErrorAlert() {
  const searchParams = useSearchParams()
  const erreur = searchParams.get('erreur')

  if (erreur === 'lien') {
    return (
      <p role="alert" className="text-sm text-alerte">
        Ce lien de réinitialisation n&rsquo;est plus valide. Demandez-en un
        nouveau.
      </p>
    )
  }

  if (erreur !== 'oauth') return null

  return (
    <p role="alert" className="text-sm text-alerte">
      La connexion avec Google a échoué. Réessayez ou utilisez votre adresse
      e-mail et votre mot de passe.
    </p>
  )
}

// Same reasoning as OAuthErrorAlert: the query string is attacker-controllable,
// so only this one exact value renders a message.
function PasswordResetConfirmation() {
  const searchParams = useSearchParams()
  if (searchParams.get('reinitialise') !== '1') return null

  return (
    <p role="status" className="text-sm text-sauge">
      Votre mot de passe a bien été modifié. Vous pouvez vous connecter.
    </p>
  )
}

export default function LoginPage() {
  const [state, formAction, pending] = useActionState(
    async (_prev: typeof initialState, formData: FormData) =>
      (await signIn(formData)) ?? {},
    initialState,
  )

  return (
    <div className="mx-auto max-w-sm py-16">
      <h1 className="mb-8 text-3xl">Connexion</h1>

      <Suspense fallback={null}>
        <OAuthErrorAlert />
        <PasswordResetConfirmation />
      </Suspense>

      <form action={formAction} className="mt-4 flex flex-col gap-4">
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

      <div className="mt-4">
        <GoogleButton label="Continuer avec Google" />
      </div>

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
