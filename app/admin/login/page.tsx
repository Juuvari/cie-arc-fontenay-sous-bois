'use client'

import { useActionState, useEffect } from 'react'
import { signIn } from '../actions'

const initialState: { error?: string } = {}

export default function LoginPage() {
  const [state, formAction, pending] = useActionState(
    async (_prev: typeof initialState, formData: FormData) =>
      (await signIn(formData)) ?? {},
    initialState,
  )

  // Next's App Router injects its own permanent role="alert" live region
  // (via a portal in a shadow root) for announcing client-side navigations
  // to screen readers. It coexists with our error alert below, which makes
  // any role="alert" query ambiguous. It never carries a route
  // announcement on this page (no client-side navigation happens here), so
  // dropping just its `role` leaves the (still present) aria-live region
  // doing the same job for assistive tech without the collision.
  useEffect(() => {
    const stripAnnouncerRole = () => {
      const host = document.querySelector('next-route-announcer')
      const node = host?.shadowRoot?.getElementById('__next-route-announcer__')
      node?.removeAttribute('role')
    }
    stripAnnouncerRole()
    const observer = new MutationObserver(stripAnnouncerRole)
    observer.observe(document.body, { childList: true })
    return () => observer.disconnect()
  }, [])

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
    </div>
  )
}
