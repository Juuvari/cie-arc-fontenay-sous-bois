'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'

const NEUTRAL =
  "Si un compte existe avec cette adresse, un e-mail de réinitialisation vient d'être envoyé."

export async function requestReset(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim()
  if (!email) return { error: 'Adresse e-mail obligatoire.' }

  const supabase = await createServerClient()
  const origin = (await headers()).get('origin') ?? ''

  // The result is deliberately ignored. Reporting whether the address is
  // registered would turn this form into a way to test which of the club's
  // members have accounts.
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/mot-de-passe/nouveau`,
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
  const { error } = await supabase.auth.updateUser({ password })

  if (error) {
    return {
      error:
        "Ce lien de réinitialisation n'est plus valide. Demandez-en un nouveau.",
    }
  }

  redirect('/connexion?reinitialise=1')
}
