'use client'

import { useEffect } from 'react'
import { Button } from '@/components/ui/Button'

// Wrapped by app/(public)/layout.tsx, same as not-found.tsx: the ancestor
// layout for this route group still renders SiteHeader/SiteFooter around
// this boundary, so it stays content-only like every other public page.
export default function PublicError({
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
    <div className="py-16 text-center">
      <p className="eyebrow-caps mb-3 text-foret">Une erreur est survenue</p>
      <h1 className="mb-4 text-4xl">Impossible d&apos;afficher cette page</h1>
      <p className="mx-auto mb-8 max-w-md text-secondaire">
        Un problème technique nous empêche d&apos;afficher cette page pour le
        moment. Vous pouvez réessayer, ou nous appeler directement au{' '}
        <a href="tel:+33658416261" className="text-foret underline decoration-laiton underline-offset-2 hover:text-sauge">
          06 58 41 62 61
        </a>
        .
      </p>
      <div className="flex flex-wrap items-center justify-center gap-4">
        <button
          type="button"
          onClick={() => reset()}
          className="label-caps inline-block rounded-sm border border-foret bg-foret px-6 py-3 font-semibold text-parchemin transition-colors hover:bg-nuit hover:border-nuit"
        >
          Réessayer
        </button>
        <Button href="/" variant="ghost">
          Retour à l&apos;accueil
        </Button>
      </div>
    </div>
  )
}
