'use client'

import { useEffect } from 'react'

// admin/layout.tsx wraps this boundary (except for errors thrown by the
// layout itself, which this cannot catch — see Next.js docs on error.js).
// Kept content-only so it works whether or not AdminNav rendered above it.
export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="mx-auto max-w-sm py-16 text-center">
      <p className="eyebrow-caps mb-3 text-foret">Une erreur est survenue</p>
      <h1 className="mb-4 text-3xl">Impossible d&apos;afficher cette page</h1>
      <p className="mb-8 text-secondaire">
        Un problème technique est survenu. Vous pouvez réessayer ; si cela
        persiste, revenez à la liste des articles ou de la galerie.
      </p>
      <button
        type="button"
        onClick={() => reset()}
        className="label-caps rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin"
      >
        Réessayer
      </button>
    </div>
  )
}
