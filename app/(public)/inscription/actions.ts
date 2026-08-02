'use server'

import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'

export async function signUp(formData: FormData) {
  const supabase = await createServerClient()

  const email = String(formData.get('email') ?? '').trim()
  const password = String(formData.get('password') ?? '')

  if (!email || !password) {
    return { error: 'Adresse e-mail et mot de passe sont obligatoires.' }
  }

  const { error } = await supabase.auth.signUp({ email, password })

  // Deliberately vague, like the login error: a distinct "already
  // registered" message would let someone test which addresses have
  // accounts.
  if (error) {
    return { error: "La demande n'a pas pu être enregistrée. Vérifiez l'adresse saisie." }
  }

  redirect('/inscription/complement')
}

export async function completeProfile(formData: FormData) {
  const supabase = await createServerClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/connexion')

  const displayName = String(formData.get('displayName') ?? '').trim()
  const message = String(formData.get('message') ?? '').trim()

  if (!displayName) return { error: 'Le nom est obligatoire.' }
  if (!message) return { error: 'Merci de vous présenter en quelques mots.' }

  const { error } = await supabase
    .from('profiles')
    .update({ display_name: displayName, signup_message: message })
    .eq('id', user.id)

  if (error) return { error: "L'enregistrement a échoué." }

  redirect('/compte/en-attente')
}
