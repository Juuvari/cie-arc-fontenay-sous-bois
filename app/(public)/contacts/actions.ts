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

  // type="email" only validates client-side; a direct POST (or a disabled
  // client) can submit anything, and this value becomes the email's
  // replyTo header.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Adresse e-mail invalide.' }
  }

  const headerList = await headers()
  // The limiter's correctness depends on `x-forwarded-for` being set by a
  // trusted proxy, not by the caller. Vercel (this app's deploy target)
  // overwrites this header reliably, so trusting its first hop is sound
  // here. It would NOT hold on a bare Node or Docker deployment without a
  // trusted reverse proxy in front — a caller could set any IP it likes
  // and the rate limiter would silently stop working.
  const ip = headerList.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'inconnu'

  const salt = process.env.RATE_LIMIT_SALT
  if (!salt) {
    // No fallback: a hardcoded default salt would make every stored hash
    // trivially reversible, turning contact_rate_limit into a plain-text
    // visitor log despite the "only a salted hash is stored" claim in its
    // migration comment. Matches lib/media.ts's stance on missing config —
    // throw loudly rather than silently degrade privacy.
    throw new Error('RATE_LIMIT_SALT is not set — cannot hash the visitor IP. Check .env.local.')
  }
  const hashed = hashIp(ip, salt)

  if (await isRateLimited(hashed)) {
    return { error: 'Trop de messages envoyés. Réessayez dans une heure.' }
  }

  const { ok } = await sendContactMessage({ name, email, message })

  if (!ok) {
    return {
      error:
        "L'envoi a échoué. Appelez-nous directement au 06 58 41 62 61.",
    }
  }

  return { sent: true }
}
