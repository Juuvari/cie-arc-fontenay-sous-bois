import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { destinationFor, getAuthContext, waitingStateFor } from '@/lib/auth-status'

export const metadata = { title: 'Votre compte' }

const PHONE_DISPLAY = '06 58 41 62 61'
const PHONE_HREF = 'tel:+33658416261'

export default async function WaitingPage() {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/connexion')

  const context = await getAuthContext(supabase, user)
  const destination = destinationFor(context)

  // Not the complement step (that redirect is enforced there, not here) —
  // this only sends away someone who does not belong on the waiting page at
  // all: an incomplete profile (back to /inscription/complement) or an
  // approved, complete member (home — nothing to wait for).
  if (destination !== '/compte/en-attente') {
    redirect(destination ?? '/')
  }

  // context.status is non-null here: destinationFor only returns
  // '/compte/en-attente' for a non-null status ('pending' or 'suspended').
  const state = waitingStateFor({
    status: context.status as 'pending' | 'suspended',
    emailConfirmed: context.emailConfirmed,
  })

  return (
    <div className="mx-auto max-w-sm py-16">
      {state === 'unconfirmed' && (
        <>
          <h1 className="mb-4 text-3xl">Vérifiez votre boîte mail</h1>
          <p className="text-sm leading-relaxed text-secondaire">
            Nous vous avons envoyé un e-mail de confirmation. Cliquez sur le
            lien qu&apos;il contient pour valider votre adresse — pensez à
            regarder aussi dans les courriers indésirables. Une fois votre
            adresse confirmée, votre demande sera examinée par la compagnie.
          </p>
        </>
      )}

      {state === 'pending' && (
        <>
          <h1 className="mb-4 text-3xl">Votre demande est en attente</h1>
          <p className="mb-6 text-sm leading-relaxed text-secondaire">
            Votre adresse est confirmée et votre demande a bien été reçue.
            La compagnie examine les nouvelles demandes régulièrement ;
            l&apos;accès à votre compte vous sera accordé dès qu&apos;elle aura
            validé votre inscription. Rien d&apos;autre à faire de votre côté
            pour l&apos;instant.
          </p>
          <p className="text-sm leading-relaxed text-secondaire">
            Une question en attendant ? Vous pouvez joindre la compagnie au{' '}
            <a
              href={PHONE_HREF}
              className="text-foret underline decoration-laiton underline-offset-2 hover:text-sauge"
            >
              {PHONE_DISPLAY}
            </a>
            .
          </p>
        </>
      )}

      {state === 'suspended' && (
        <>
          <h1 className="mb-4 text-3xl">Accès suspendu</h1>
          <p className="mb-6 text-sm leading-relaxed text-secondaire">
            L&apos;accès à votre compte est actuellement suspendu par la
            compagnie. Pour en connaître la raison ou en discuter, contactez
            la compagnie directement.
          </p>
          <p className="text-sm leading-relaxed text-secondaire">
            <a
              href={PHONE_HREF}
              className="text-foret underline decoration-laiton underline-offset-2 hover:text-sauge"
            >
              {PHONE_DISPLAY}
            </a>
          </p>
        </>
      )}
    </div>
  )
}
