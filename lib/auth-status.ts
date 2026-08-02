export type MemberStatus = 'pending' | 'approved' | 'suspended'

export type AuthContext = {
  status: MemberStatus | null
  hasProfileDetails: boolean
  emailConfirmed: boolean
}

/**
 * Where an authenticated user belongs, or null to let them through.
 * Suspended members share the waiting page with pending ones: it explains
 * their situation and offers the club's contact details, which is more
 * useful than a dead end.
 */
export function destinationFor(context: AuthContext): string | null {
  if (context.status === null) return '/connexion'
  if (!context.hasProfileDetails) return '/inscription/complement'
  if (context.status !== 'approved') return '/compte/en-attente'
  return null
}
