'use server'

import { headers } from 'next/headers'
import { hashIp, isRateLimited } from '@/lib/rate-limit'
import { sendContactMessage } from '@/lib/email'

export async function submitContact(formData: FormData) {
  // Honeypot: a hidden field only an automated submitter fills in.
  // Report success so the bot does not learn it was caught.
  if (String(formData.get('site') ?? '')) return { sent: true }

  const name = String(formData.get('name') ?? '').trim()
  const email = String(formData.get('email') ?? '').trim()
  const message = String(formData.get('message') ?? '').trim()

  if (!name || !email || !message) {
    return { error: 'Tous les champs sont obligatoires.' }
  }

  const headerList = await headers()
  // The limiter's correctness depends on `x-forwarded-for` being set by a
  // trusted proxy, not by the caller. Vercel (this app's deploy target)
  // overwrites this header reliably, so trusting its first hop is sound
  // here. It would NOT hold on a bare Node or Docker deployment without a
  // trusted reverse proxy in front — a caller could set any IP it likes
  // and the rate limiter would silently stop working.
  const ip = headerList.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'inconnu'
  const hashed = hashIp(ip, process.env.RATE_LIMIT_SALT ?? 'sel-par-defaut')

  if (await isRateLimited(hashed)) {
    return { error: 'Trop de messages envoyés. Réessayez dans une heure.' }
  }

  const { ok } = await sendContactMessage({ name, email, message })

  if (!ok) {
    return {
      error:
        "L'envoi a échoué. Écrivez-nous directement à contact@ciedarcfontenaysbois.fr.",
    }
  }

  return { sent: true }
}
