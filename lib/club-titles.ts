/**
 * The club's own vocabulary, taken from
 * content/pages/la-compagnie/direction.mdx. Nothing here is invented, and
 * nothing here has been confirmed by the club either — the page it came
 * from was written while the old site was returning 503s. It is on the
 * verification list in docs/HANDOFF.md.
 *
 * These slugs are also a CHECK constraint in 0008_member_directory.sql.
 * Adding one means a migration; they must stay in step.
 */

export const BUREAU_ROLES = [
  'capitaine',
  'lieutenant',
  'secretaire_general',
  'secretaire_adjoint',
  'tresorier_general',
  'tresorier_adjoint',
  'commission_travaux',
] as const

export const TITRES = [
  'censeur',
  'officier_de_tir',
  'porte_drapeau',
  'porte_drapeau_adjoint',
  'connetable',
  'empereur',
  'roy',
  'roitelet',
] as const

export type BureauRole = (typeof BUREAU_ROLES)[number]
export type Titre = (typeof TITRES)[number]

/**
 * Offices, and they inflect — direction.mdx writes "Secrétaire générale"
 * for one holder and "Trésorier général" for another. One label has to
 * serve whoever holds the office and this cycle stores nobody's gender,
 * so the labels take the inclusive form.
 */
const BUREAU_LABELS: Record<BureauRole, string> = {
  capitaine: 'Capitaine / Président·e',
  lieutenant: 'Lieutenant·e / Vice-président·e',
  secretaire_general: 'Secrétaire général·e',
  secretaire_adjoint: 'Secrétaire adjoint·e',
  tresorier_general: 'Trésorier·ère général·e',
  tresorier_adjoint: 'Trésorier·ère adjoint·e',
  commission_travaux: 'Commission travaux',
}

/**
 * The chevalerie tradition, and these are invariable. A woman who wins the
 * tir is empereur, not empereuse — the title belongs to the tradition
 * rather than to its holder, and direction.mdx bears that out: Censeur :
 * Anne Buclin, Roy : Annie Folliet, Connétable : Paulette Bonnardot.
 * Adding inclusive forms here would be a correction the club has not made.
 */
const TITRE_LABELS: Record<Titre, string> = {
  censeur: 'Censeur',
  officier_de_tir: 'Officier de tir',
  porte_drapeau: 'Porte-drapeau',
  porte_drapeau_adjoint: 'Porte-drapeau adjoint',
  connetable: 'Connétable',
  empereur: 'Empereur',
  roy: 'Roy',
  roitelet: 'Roitelet',
}

/**
 * null for "holds no such title" and null for "unknown slug" alike. An
 * unknown slug must never be rendered raw: the database CHECK should make
 * it impossible, and if one ever appears the page should show nothing
 * rather than print `grand-manitou` at a club member.
 */
export function bureauRoleLabel(slug: string | null): string | null {
  if (slug === null) return null
  return BUREAU_LABELS[slug as BureauRole] ?? null
}

export function titreLabel(slug: string | null): string | null {
  if (slug === null) return null
  return TITRE_LABELS[slug as Titre] ?? null
}
