export type NavItem = { label: string; href: string }

export const NAV_ITEMS: NavItem[] = [
  { label: 'La Compagnie', href: '/la-compagnie' },
  { label: 'Tradition', href: '/tradition-et-chevalerie' },
  { label: 'Pratiquer', href: '/pratiquer' },
  { label: 'Actualités', href: '/actualites' },
  { label: 'Agenda', href: '/agenda' },
  { label: 'Galerie', href: '/galerie' },
  { label: 'Contact', href: '/contacts' },
]

/**
 * A nav item is active when the current path is the item's path or a child
 * of it. The trailing-slash comparison prevents "/pratiquer" from matching
 * "/pratiquer-ailleurs".
 */
export function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(`${href}/`)
}
