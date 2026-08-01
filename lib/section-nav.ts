import type { ContentPage } from '@/lib/content'

export type SectionNavItem = {
  label: string
  href: string
  current: boolean
}

/** Label for a section's hub page when its own title merely repeats the
 * section name — "Présentation" reads better as a nav item than a
 * restated section title. */
const HUB_LABEL = 'Présentation'

function toHref(slug: string[]): string {
  return `/${slug.join('/')}`
}

function byOrderThenTitle(a: ContentPage, b: ContentPage): number {
  const orderA = a.frontmatter.order ?? Number.POSITIVE_INFINITY
  const orderB = b.frontmatter.order ?? Number.POSITIVE_INFINITY
  if (orderA !== orderB) return orderA - orderB
  return a.frontmatter.title.localeCompare(b.frontmatter.title, 'fr')
}

/**
 * Derives the sub-navigation for the section containing `slug`, from the
 * full content tree. Pages share a section when their slug's first
 * segment matches. The section's own hub page (slug length 1) always
 * leads the list; the remaining pages are ordered by frontmatter `order`,
 * then title.
 *
 * Returns an empty array when the page isn't part of a multi-page
 * section — top-level slugs, unknown slugs, or a section with only its
 * hub page (or only one page total) — since a lone page has nothing to
 * navigate between.
 */
export function getSectionNav(pages: ContentPage[], slug: string[]): SectionNavItem[] {
  if (slug.length === 0) return []

  const section = slug[0]
  const sectionPages = pages.filter((page) => page.slug[0] === section)

  if (sectionPages.length <= 1) return []

  const hub = sectionPages.find((page) => page.slug.length === 1)
  const children = sectionPages
    .filter((page) => page.slug.length > 1)
    .sort(byOrderThenTitle)

  // Every section is expected to have a hub (an index.mdx, slug length 1)
  // — if one is somehow missing, this silently falls back to listing just
  // the children with no leading "Présentation" entry, rather than
  // throwing.
  const ordered = hub ? [hub, ...children] : children
  const currentHref = toHref(slug)

  return ordered.map((page) => {
    const href = toHref(page.slug)
    return {
      label: page.slug.length === 1 ? HUB_LABEL : page.frontmatter.title,
      href,
      current: href === currentHref,
    }
  })
}

export type SectionChild = { label: string; href: string }

/**
 * The child pages of a section (excluding its own hub page), ordered by
 * frontmatter `order` then title. Used by the footer sitemap, which links
 * to each section's hub separately (as the group heading) and only needs
 * the children listed underneath it.
 */
export function getSectionChildren(pages: ContentPage[], sectionSlug: string): SectionChild[] {
  return pages
    .filter((page) => page.slug[0] === sectionSlug && page.slug.length > 1)
    .sort(byOrderThenTitle)
    .map((page) => ({ label: page.frontmatter.title, href: toHref(page.slug) }))
}
