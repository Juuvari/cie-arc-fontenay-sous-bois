'use server'

import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import {
  RECOVERY_COOKIE,
  RECOVERY_COOKIE_PATH,
  RECOVERY_DESTINATION,
} from '@/lib/recovery'

const NEUTRAL =
  "Si un compte existe avec cette adresse, un e-mail de réinitialisation vient d'être envoyé."

const INVALID_LINK = {
  error: "Ce lien de réinitialisation n'est plus valide. Demandez-en un nouveau.",
}

export async function requestReset(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim()
  if (!email) return { error: 'Adresse e-mail obligatoire.' }

  const supabase = await createServerClient()
  const origin = (await headers()).get('origin') ?? ''

  // The result is deliberately ignored. Reporting whether the address is
  // registered would turn this form into a way to test which of the club's
  // members have accounts.
  //
  // The link routes through /auth/callback, not straight to
  // /mot-de-passe/nouveau: that route is the only place that exchanges the
  // recovery code GoTrue appends, and it sets the cookie setNewPassword
  // gates on. `next` is only ever compared there, never used as a redirect
  // target — see the route handler.
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=${RECOVERY_DESTINATION}`,
  })

  return { sent: NEUTRAL }
}

export async function setNewPassword(formData: FormData) {
  const password = String(formData.get('password') ?? '')
  const confirmation = String(formData.get('confirmation') ?? '')

  if (password.length < 8) {
    return { error: 'Le mot de passe doit contenir au moins 8 caractères.' }
  }
  if (password !== confirmation) {
    return { error: 'Les deux mots de passe ne correspondent pas.' }
  }

  // Both conditions are required: the cookie proves a recovery link was
  // followed, the session proves it was valid. The cookie without a session
  // cannot call updateUser; a session without the cookie is just the
  // ordinary signed-in member this gate exists to stop.
  const cookieStore = await cookies()
  if (cookieStore.get(RECOVERY_COOKIE)?.value !== '1') return INVALID_LINK

  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return INVALID_LINK

  const { error } = await supabase.auth.updateUser({ password })
  if (error) return INVALID_LINK

  // Clear the cookie and sign out on success. Signing out ends the recovery
  // session and forces one real login with the new password, which is also
  // the member's own confirmation that it worked. redirect() throws, so it
  // must come after both.
  cookieStore.set(RECOVERY_COOKIE, '', { path: RECOVERY_COOKIE_PATH, maxAge: 0 })
  await supabase.auth.signOut()
  redirect('/connexion?reinitialise=1')
}
