import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { destinationFor, getAuthContext } from '@/lib/auth-status'
import { CompleteProfileForm } from './CompleteProfileForm'

export const metadata = { title: 'Se présenter' }

export default async function CompleteProfilePage() {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/connexion')

  // This is the gate that makes the complement step non-skippable: it runs
  // on every load of this page, server-side, before anything renders — not
  // just when the form is submitted. Reaching /compte/en-attente before
  // completing this step redirects straight back here.
  const destination = destinationFor(await getAuthContext(supabase, user))

  // Anything other than "belongs here" sends them elsewhere — including
  // null (an already-approved, already-complete member has no reason to
  // fill this in again), which maps to home, the same "already done, go
  // home" precedent middleware.ts uses for a signed-in visitor at
  // /connexion.
  if (destination !== '/inscription/complement') {
    redirect(destination ?? '/')
  }

  return (
    <div className="mx-auto max-w-sm py-16">
      <h1 className="mb-4 text-3xl">Se présenter</h1>

      <p className="mb-8 text-sm leading-relaxed text-secondaire">
        Une dernière étape avant l&apos;examen de votre demande : dites-nous qui
        vous êtes. Cela aide la compagnie à identifier rapidement les
        nouvelles demandes.
      </p>

      <CompleteProfileForm />
    </div>
  )
}
