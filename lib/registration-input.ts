import { formatSessionDate, SLOT_LABELS, type Slot } from '@/lib/sessions'

export type RegistrationInput = {
  firstName: string
  lastName: string
  email: string
  phone: string
  club: string
}

export type RegistrationResult = 'ok' | 'complet' | 'ferme' | 'doublon'

/** Long enough for any real name, club or number; short enough to bound a row. */
const MAX_FIELD = 120

export function validateRegistration(raw: {
  firstName: string
  lastName: string
  email: string
  phone: string
  club: string
}): { input: RegistrationInput } | { error: string } {
  const input: RegistrationInput = {
    firstName: raw.firstName.trim(),
    lastName: raw.lastName.trim(),
    // Not lowercased: the archer's own capitalisation is theirs. The unique
    // index does the case-insensitive comparison in Postgres.
    email: raw.email.trim(),
    phone: raw.phone.trim(),
    club: raw.club.trim(),
  }

  if (!input.firstName || !input.lastName || !input.email || !input.phone || !input.club) {
    return { error: 'Tous les champs sont obligatoires.' }
  }

  if (Object.values(input).some((value) => value.length > MAX_FIELD)) {
    return { error: 'Un des champs est trop long.' }
  }

  // Only email was regex-checked before this: firstName reaches
  // registration-email.ts as `Bonjour ${firstName},` in a plain-text body
  // sent to an address the submitter chose, and nobody else verifies. A
  // newline there is not cosmetic — it is an injected line in a mail sent
  // from the club's own domain, to a victim the submitter picked, burning
  // the club's freshly-earned sender reputation. Every text field gets the
  // same control-character check .trim() cannot provide: trim only strips
  // leading/trailing whitespace, never an embedded \n, \r or other control
  // character in the middle of a value.
  if (Object.values(input).some((value) => /[\x00-\x1f\x7f]/.test(value))) {
    return { error: 'Un des champs contient un caractère interdit.' }
  }

  // Same shape as the contact form's check. type="email" only validates in
  // the browser, and a direct POST can send anything.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
    return { error: 'Adresse e-mail invalide.' }
  }

  return { input }
}

/**
 * The four answers register_for_session can give, in French.
 *
 * For 'ok' | 'complet' | 'doublon', sessionDate and slot must be the values
 * register_for_session itself returned — read under its row lock, not a
 * client-supplied copy that might be stale. 'ferme' never touches them, on
 * purpose: register_for_session returns null for both on that branch, since
 * a stranger must not learn anything about a session id that doesn't exist
 * or isn't open, and this function must tolerate that null pair rather than
 * require the caller to invent a placeholder.
 *
 * The confirmation-email sentence is NOT part of this function: whether the
 * send actually succeeded is only known after register_for_session returns,
 * so the caller appends it (or its failure counterpart) itself.
 */
/**
 * The 'ferme' answer, as its own export.
 *
 * register_for_session deliberately returns no date and no slot on that
 * branch, so that "no such session" and "not open to the public" are
 * indistinguishable to a stranger probing session ids. A caller therefore
 * has nothing true to pass to messageFor, and passing the client's own
 * copies would make the no-leak guarantee depend on this function
 * continuing to ignore them. Use this constant instead.
 */
export const FERME_MESSAGE = "Les inscriptions ne sont pas ouvertes pour cette demi-journée."

export function messageFor(
  result: RegistrationResult,
  sessionDate: string,
  slot: Slot,
): string {
  switch (result) {
    case 'ok': {
      const when = `${formatSessionDate(sessionDate)}, ${SLOT_LABELS[slot].toLowerCase()}`
      return `Votre inscription est enregistrée pour le ${when} (${SLOT_LABELS[slot]}).`
    }
    case 'complet': {
      const when = `${formatSessionDate(sessionDate)}, ${SLOT_LABELS[slot].toLowerCase()}`
      return `Cette demi-journée est complète (${when}).`
    }
    case 'ferme':
      return FERME_MESSAGE
    case 'doublon': {
      const when = `${formatSessionDate(sessionDate)}, ${SLOT_LABELS[slot].toLowerCase()}`
      return `Vous êtes déjà inscrit pour le ${when}.`
    }
  }
}
