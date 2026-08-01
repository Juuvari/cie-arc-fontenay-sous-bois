import { Resend } from 'resend'

export type ContactInput = { name: string; email: string; message: string }

/**
 * Delivery is isolated here so swapping providers touches one file.
 * Spec §14 leaves the provider choice open; Resend's free tier is ample
 * for a club's contact volume.
 */
export async function sendContactMessage(input: ContactInput): Promise<{ ok: boolean }> {
  const apiKey = process.env.RESEND_API_KEY
  const to = process.env.CONTACT_RECIPIENT
  const from = process.env.CONTACT_SENDER

  if (!apiKey || !to || !from) return { ok: false }

  try {
    const resend = new Resend(apiKey)

    const { error } = await resend.emails.send({
      // CONTACT_SENDER and CONTACT_RECIPIENT are both deployment
      // configuration, not known addresses — neither is guessable.
      // CONTACT_SENDER must be a domain Resend has verified for this
      // account, or sending fails at the first real message; the club's
      // phone number (surfaced in actions.ts on failure) is the fallback
      // contact route, since no email address for this club has been
      // confirmed to work.
      from,
      to,
      replyTo: input.email,
      subject: `Message du site — ${input.name}`,
      text: `De : ${input.name} <${input.email}>\n\n${input.message}`,
    })

    return { ok: !error }
  } catch {
    return { ok: false }
  }
}
