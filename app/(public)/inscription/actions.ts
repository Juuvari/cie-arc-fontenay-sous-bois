'use server'

import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { notifyAdminsOfSignup } from '@/lib/notify-admins'
import { destinationFor, getAuthContext } from '@/lib/auth-status'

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

  // The page-level gate (complement/page.tsx) keeps an already-approved
  // member from ever seeing this form, but that gate never runs for a
  // direct POST to this server action. Without a check here, an approved
  // member resubmitting it would re-run the update and — now that this
  // action has an outbound side effect — fire a spurious admin
  // notification too.
  //
  // Gated on the status itself, not on where destinationFor would send
  // them. destinationFor tests hasProfileDetails *before* status, so a
  // suspended account that never completed this form also resolves to
  // '/inscription/complement' — an admin who suspends a spam signup before
  // it fills in the form would find it could still write its profile and
  // burn the notification bucket, leaving a genuine applicant in the same
  // fifteen minutes unannounced. Only a pending account that has not yet
  // completed the step belongs here.
  const context = await getAuthContext(supabase, user)
  if (context.status !== 'pending' || context.hasProfileDetails) {
    redirect(destinationFor(context) ?? '/')
  }

  const displayName = String(formData.get('displayName') ?? '').trim()
  const message = String(formData.get('message') ?? '').trim()

  if (!displayName) return { error: 'Le nom est obligatoire.' }
  if (!message) return { error: 'Merci de vous présenter en quelques mots.' }

  const { error } = await supabase
    .from('profiles')
    .update({ display_name: displayName, signup_message: message })
    .eq('id', user.id)

  if (error) return { error: "L'enregistrement a échoué." }

  // Notify on completion, not on signUp: a half-finished registration has
  // no name and is not yet actionable. Scheduled with after() rather than
  // awaited: Resend's SDK calls fetch with no AbortSignal and no timeout,
  // and the send loop is sequential, so awaiting it here would mean a
  // hung Resend call turns into the applicant's own request hanging (and
  // potentially a 504) after their profile has already been written.
  // after() runs it once the response is on its way, so it can never
  // affect what the applicant sees.
  after(() => notifyAdminsOfSignup())

  redirect('/compte/en-attente')
}
