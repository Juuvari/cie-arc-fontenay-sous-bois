'use server'

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import { hashIp } from '@/lib/rate-limit'
import { isRegistrationRateLimited } from '@/lib/registration-rate-limit'
import {
  FERME_MESSAGE,
  messageFor,
  validateRegistration,
  type RegistrationResult,
} from '@/lib/registration-input'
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

/**
 * A crafted multipart POST can put a File where a text field belongs.
 * `String(file)` is the non-empty literal `"[object File]"`, which would
 * sail past every trim/length/honeypot check below as if it were real text.
 * Anything that isn't already a string is treated as absent.
 */
function textField(formData: FormData, key: string): string {
  const value = formData.get(key)
  return typeof value === 'string' ? value : ''
}

/** What register_for_session's jsonb return actually contains. */
type RegisterForSessionResponse = {
  result: RegistrationResult
  session_date: string | null
  slot: Slot | null
  event_title: string | null
}

const SLUG_SHAPE = /^[a-z0-9-]+$/

export async function registerForSession(formData: FormData) {
  // Honeypot: a hidden field only an automated submitter fills in.
  //
  // Unlike app/(public)/contacts/actions.ts's honeypot, this does NOT
  // report fake success. Two reasons: a fake "confirmed" here is trivially
  // distinguishable from a real one (no date, no email sentence), so it
  // does not fool a bot worth the name — and worse, an aria-hidden,
  // autocomplete="off" field is exactly the kind some password managers and
  // assistive tools fill in anyway, which would tell a real archer they
  // hold a place under a HARD capacity when they hold nothing. A soft,
  // retryable error costs a bot nothing (it is caught by the fail-closed
  // rate limiter on the next attempt) and gives a genuine false positive a
  // signal instead of a lie.
  if (textField(formData, 'site')) {
    return { error: 'Une erreur est survenue. Réessayez.' }
  }

  const sessionId = textField(formData, 'sessionId')
  const slug = textField(formData, 'slug')
  const slot = textField(formData, 'slot') as Slot

  if (!sessionId) return { error: 'Demi-journée inconnue.' }
  if (slot !== 'matin' && slot !== 'apres_midi') {
    return { error: 'Demi-journée inconnue.' }
  }

  const validated = validateRegistration({
    firstName: textField(formData, 'firstName'),
    lastName: textField(formData, 'lastName'),
    email: textField(formData, 'email'),
    phone: textField(formData, 'phone'),
    club: textField(formData, 'club'),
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
    // Never log the email, the phone or the name — and prefer the error
    // code over .message, since a Postgres message can echo the offending
    // value back (e.g. an invalid-input-syntax error quotes the bad UUID).
    console.error('register_for_session failed:', error.code)
    return { error: "L'inscription a échoué. Réessayez plus tard." }
  }

  const response = data as RegisterForSessionResponse

  if (response.result === 'ferme') {
    // A dedicated constant, not messageFor with the form's own copies:
    // register_for_session returns no date or slot here on purpose, so that
    // "no such session" and "not open" stay indistinguishable. Passing the
    // client's values would make that guarantee depend on messageFor
    // continuing to ignore them, which nothing enforces.
    return { error: FERME_MESSAGE }
  }

  if (response.result !== 'ok') {
    // 'complet' | 'doublon': register_for_session already read the true
    // row under its lock, so its date/slot are trusted over the client's.
    return { error: messageFor(response.result, response.session_date!, response.slot!) }
  }

  const dbSessionDate = response.session_date!
  const dbSlot = response.slot!
  const dbEventTitle = response.event_title ?? ''

  const { ok } = await sendRegistrationEmail(
    validated.input.email,
    registrationEmail({
      eventTitle: dbEventTitle,
      sessionDate: dbSessionDate,
      slot: dbSlot,
      firstName: validated.input.firstName,
    }),
  )

  const base = messageFor('ok', dbSessionDate, dbSlot)
  // Deliberately non-fatal: losing a real booking because a mailer hiccuped
  // is worse than a missing email, so the registration stands either way.
  // But the archer must not be told a courriel is coming when it is not —
  // while Resend is on its sandbox sender, failure is the normal case, not
  // the exception, so the on-screen text has to be the one thing they can
  // rely on either way.
  const confirmed = ok
    ? `${base} Un courriel de confirmation vous a été envoyé.`
    : `${base} Nous n'avons pas pu vous envoyer de courriel de confirmation : conservez cette page comme preuve d'inscription.`

  if (!ok) {
    console.error('registration confirmation email failed for a registration that succeeded')
  }

  // Never trust an arbitrary slug into a path: constrain its shape before
  // it reaches revalidatePath.
  if (slug && SLUG_SHAPE.test(slug)) revalidatePath(`/agenda/${slug}`)

  return { confirmed }
}
