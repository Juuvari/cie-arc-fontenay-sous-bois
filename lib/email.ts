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

  if (!apiKey || !to) return { ok: false }

  try {
    const resend = new Resend(apiKey)

    const { error } = await resend.emails.send({
      // Two different addresses, both intentional: this is the automated
      // envelope sender (Resend must be authorised to send as this
      // domain). `contact@…`, hardcoded in actions.ts as the delivery-
      // failure fallback, is the address a human reads and replies from.
      // Do not "fix" this into one address.
      from: process.env.CONTACT_SENDER ?? 'site@ciedarcfontenaysbois.fr',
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
