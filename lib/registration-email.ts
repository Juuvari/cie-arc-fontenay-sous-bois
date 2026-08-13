import { Resend } from 'resend'
import { formatSessionDate, SLOT_LABELS, type Slot } from '@/lib/sessions'

// Same fallback app/robots.ts and app/sitemap.ts already use for the site's
// own canonical origin.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.ciedarcfontenaysbois.fr'

/**
 * A SAMPLE the club is expected to rewrite. The wording lives here alone,
 * with no logic in it, so editing the text cannot break the send.
 *
 * Nothing here is invented: the event title, the date and the slot all come
 * from the caller. No price, no hour and no address appears, because none
 * has been confirmed.
 */
export function registrationEmail(args: {
  eventTitle: string
  sessionDate: string
  slot: Slot
  firstName: string
}): { subject: string; text: string } {
  const when = formatSessionDate(args.sessionDate)
  const slotLabel = SLOT_LABELS[args.slot]

  return {
    subject: `Inscription confirmée — ${args.eventTitle}`,
    text: [
      `Bonjour ${args.firstName},`,
      ``,
      `Votre inscription est enregistrée pour :`,
      ``,
      `    ${args.eventTitle}`,
      `    ${when}`,
      `    ${slotLabel}`,
      ``,
      // NOT "répondez à ce courriel" — CONTACT_SENDER is
      // onboarding@resend.dev while Resend stays on its sandbox sender, so
      // a reply goes nowhere and is silently dropped. There is no
      // self-service cancellation, which makes this line the entire
      // cancellation path: it must point somewhere that actually reaches
      // the club. Pointing at the site's own contact page, rather than
      // inventing an address, is the one link this codebase can vouch for.
      `Pour annuler ou modifier votre inscription, contactez la Compagnie`,
      `d'Arc de Fontenay-sous-Bois : ${SITE_URL}/contacts`,
      ``,
      `À bientôt sur le pas de tir,`,
      `La Compagnie d'Arc de Fontenay-sous-Bois`,
    ].join('\n'),
  }
}

/**
 * Delivery is isolated here so swapping providers touches one file, matching
 * lib/email.ts.
 *
 * NOTE: while Resend is on its sandbox sender, this reaches only the address
 * that owns the Resend account and every other recipient is silently
 * dropped. The caller must treat a failure — and a silent success — as
 * non-fatal: the on-screen confirmation is what the archer can rely on.
 */
export async function sendRegistrationEmail(
  to: string,
  body: { subject: string; text: string },
): Promise<{ ok: boolean }> {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.CONTACT_SENDER

  if (!apiKey || !from) return { ok: false }

  try {
    const resend = new Resend(apiKey)
    const { error } = await resend.emails.send({
      from,
      to,
      subject: body.subject,
      text: body.text,
    })
    return { ok: !error }
  } catch {
    return { ok: false }
  }
}
