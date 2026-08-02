'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { RECOVERY_DESTINATION } from '@/lib/recovery'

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
  // recovery code GoTrue appends. `next` is only ever compared there, never
  // used as a redirect target — see the route handler.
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

  const supabase = await createServerClient()

  // The gate is the session's own amr claim, not a cookie. A session
  // established by following a recovery link carries
  // amr: [{ method: 'recovery', ... }]; an ordinary password login carries
  // method: 'password'. This binds the authorisation to the real recovery
  // session *and* to the user who owns it, and it expires with the session
  // rather than on a wall clock — unlike a cookie, it cannot be inherited by
  // a later, unrelated session in the same browser.
  const { data } = await supabase.auth.getClaims()
  const amr = data?.claims?.amr
  const viaRecovery =
    Array.isArray(amr) &&
    amr.some((entry) => typeof entry === 'object' && entry?.method === 'recovery')
  if (!viaRecovery) return INVALID_LINK

  const { error } = await supabase.auth.updateUser({ password })
  if (error) {
    return error.code === 'same_password'
      ? { error: "Le nouveau mot de passe doit être différent de l'ancien." }
      : INVALID_LINK
  }

  // Sign out on success. Signing out ends the recovery session and forces
  // one real login with the new password, which is also the member's own
  // confirmation that it worked. redirect() throws, so it must come last.
  await supabase.auth.signOut()
  redirect('/connexion?reinitialise=1')
}
