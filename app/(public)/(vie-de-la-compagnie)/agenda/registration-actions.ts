'use server'

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import { hashIp } from '@/lib/rate-limit'
import { isRegistrationRateLimited } from '@/lib/registration-rate-limit'
import { messageFor, validateRegistration, type RegistrationResult } from '@/lib/registration-input'
import { registrationEmail, sendRegistrationEmail } from '@/lib/registration-email'
import type { Slot } from '@/lib/sessions'

/**
 * register_for_session has execute revoked from anon AND authenticated, so
 * this action holds the only client that may call it. That is the whole
 * reason the service role appears here: the caller is anonymous, so there is
 * no auth.uid() for a policy to police.
 *
 * What this action decides is anti-abuse only — the honeypot, the rate
 * limit, the field shapes. Whether a session is open and whether a place
 * remains are decided inside the function, under a row lock. Do not move
 * either judgement up here.
 */
function serviceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

export async function registerForSession(formData: FormData) {
  // Honeypot: a hidden field only an automated submitter fills in. Report
  // success so the bot does not learn it was caught — same stance as
  // app/(public)/contacts/actions.ts.
  if (String(formData.get('site') ?? '')) {
    return { confirmed: 'Votre inscription est enregistrée.' }
  }

  const sessionId = String(formData.get('sessionId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  const sessionDate = String(formData.get('sessionDate') ?? '')
  const slot = String(formData.get('slot') ?? '') as Slot

  if (!sessionId) return { error: 'Demi-journée inconnue.' }
  if (slot !== 'matin' && slot !== 'apres_midi') {
    return { error: 'Demi-journée inconnue.' }
  }

  const validated = validateRegistration({
    firstName: String(formData.get('firstName') ?? ''),
    lastName: String(formData.get('lastName') ?? ''),
    email: String(formData.get('email') ?? ''),
    phone: String(formData.get('phone') ?? ''),
    club: String(formData.get('club') ?? ''),
  })
  if ('error' in validated) return { error: validated.error }

  const headerList = await headers()
  // Correct only because Vercel overwrites x-forwarded-for at its edge. On a
  // bare Node or Docker deploy without a trusted proxy, a caller could set
  // any IP and the limiter would silently stop working — the same caveat
  // app/(public)/contacts/actions.ts documents.
  const ip = headerList.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'inconnu'

  const salt = process.env.RATE_LIMIT_SALT
  if (!salt) {
    // No fallback: a hardcoded salt would make every stored hash trivially
    // reversible, turning the limiter's table into a plain-text visitor log.
    throw new Error('RATE_LIMIT_SALT is not set — cannot hash the visitor IP. Check .env.local.')
  }

  if (await isRegistrationRateLimited(hashIp(ip, salt))) {
    return { error: 'Trop de tentatives. Réessayez dans une heure.' }
  }

  const { data, error } = await serviceClient().rpc('register_for_session', {
    p_session_id: sessionId,
    p_first_name: validated.input.firstName,
    p_last_name: validated.input.lastName,
    p_email: validated.input.email,
    p_phone: validated.input.phone,
    p_club: validated.input.club,
  })

  if (error) {
    // Never log the email, the phone or the name.
    console.error('register_for_session failed:', error.message)
    return { error: "L'inscription a échoué. Réessayez plus tard." }
  }

  const result = data as RegistrationResult
  if (result !== 'ok') {
    return { error: messageFor(result, sessionDate, slot) }
  }

  const eventTitle = String(formData.get('eventTitle') ?? '')
  const { ok } = await sendRegistrationEmail(
    validated.input.email,
    registrationEmail({
      eventTitle,
      sessionDate,
      slot,
      firstName: validated.input.firstName,
    }),
  )
  if (!ok) {
    // Deliberately non-fatal. Losing a real booking because a mailer
    // hiccuped is worse than a missing email, and the on-screen
    // confirmation below already carries the date. While Resend is on its
    // sandbox sender this will be the normal case, not the exception.
    console.error('registration confirmation email failed for a registration that succeeded')
  }

  if (slug) revalidatePath(`/agenda/${slug}`)
  return { confirmed: messageFor('ok', sessionDate, slot) }
}
