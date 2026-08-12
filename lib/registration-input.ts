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

  // Same shape as the contact form's check. type="email" only validates in
  // the browser, and a direct POST can send anything.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
    return { error: 'Adresse e-mail invalide.' }
  }

  return { input }
}

/** The four answers register_for_session can give, in French. */
export function messageFor(
  result: RegistrationResult,
  sessionDate: string,
  slot: Slot,
): string {
  const when = `${formatSessionDate(sessionDate)}, ${SLOT_LABELS[slot].toLowerCase()}`

  switch (result) {
    case 'ok':
      return `Votre inscription est enregistrée pour le ${when} (${SLOT_LABELS[slot]}). Un courriel de confirmation vous a été envoyé.`
    case 'complet':
      return `Cette demi-journée est complète (${when}).`
    case 'ferme':
      return "Les inscriptions ne sont pas ouvertes pour cette demi-journée."
    case 'doublon':
      return `Vous êtes déjà inscrit pour le ${when}.`
  }
}
