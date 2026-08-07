export type NavItem = {
  label: string
  href: string
  /**
   * Extra path prefixes this item owns, for a label that names a group
   * rather than a single page. Only "Vie de la compagnie" uses it: it
   * links to /actualites — the group's default view — but must also look
   * active on /agenda and /galerie, which have no shared URL prefix.
   */
  alsoOwns?: string[]
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'La Compagnie', href: '/la-compagnie' },
  { label: 'Tradition', href: '/tradition-et-chevalerie' },
  { label: 'Pratiquer', href: '/pratiquer' },
  { label: 'Vie de la compagnie', href: '/actualites', alsoOwns: ['/agenda', '/galerie'] },
  { label: 'Contact', href: '/contacts' },
]

/** The three pages grouped under "Vie de la compagnie", in display order. */
export const VIE_ITEMS: NavItem[] = [
  { label: 'Actualités', href: '/actualites' },
  { label: 'Agenda', href: '/agenda' },
  { label: 'Galerie', href: '/galerie' },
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

/**
 * Whether a header item should be highlighted. Composes isActive rather
 * than replacing it: the rule for a single path is unchanged, and a
 * grouped item is simply that rule applied to several paths.
 */
export function isItemActive(pathname: string, item: NavItem): boolean {
  if (isActive(pathname, item.href)) return true
  return (item.alsoOwns ?? []).some((owned) => isActive(pathname, owned))
}
