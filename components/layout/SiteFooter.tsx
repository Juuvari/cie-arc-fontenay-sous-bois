import Link from 'next/link'
import { NAV_ITEMS, VIE_ITEMS } from '@/lib/nav'
import { listContentPages } from '@/lib/content'
import { getSectionChildren } from '@/lib/section-nav'

// Sections (as opposed to grouped or childless top-level destinations) are
// the NAV_ITEMS whose href matches a section slug in the content tree.
const SECTION_SLUGS = ['la-compagnie', 'tradition-et-chevalerie', 'pratiquer']

export async function SiteFooter() {
  const pages = await listContentPages()

  const groups = NAV_ITEMS.map((item) => {
    const sectionSlug = item.href.replace(/^\//, '')
    if (item.alsoOwns) {
      // The grouped nav item (currently just "Vie de la compagnie") has no
      // section slug of its own to look up — its children are the group's
      // own item list, Actualités included even though the heading already
      // links there, so a visitor scanning for that word still finds it.
      return { ...item, children: VIE_ITEMS }
    }
    const children = SECTION_SLUGS.includes(sectionSlug)
      ? getSectionChildren(pages, sectionSlug)
      : []
    return { ...item, children }
  })

  return (
    <footer className="mt-20 bg-foret text-parchemin">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex flex-col gap-10 md:flex-row md:justify-between">
          <div>
            <p className="font-serif text-lg">Compagnie d&apos;Arc de Fontenay-sous-Bois</p>
            <p className="mt-2 text-sm text-parchemin/70">
              N° d&apos;affiliation FFTA : 08 94 260
              <br />
              N° de déclaration DDJS : 09404ET0097
            </p>
          </div>

          <nav aria-label="Plan du site">
            <ul className="grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3">
              {groups.map((group) => (
                <li key={group.href}>
                  <Link href={group.href} className="label-caps text-parchemin/80 hover:text-laiton-clair">
                    {group.label}
                  </Link>
                  {group.children.length > 0 && (
                    <ul className="mt-3 flex flex-col gap-2">
                      {group.children.map((child) => (
                        <li key={child.href}>
                          <Link
                            href={child.href}
                            className="text-sm text-parchemin/70 hover:text-laiton-clair"
                          >
                            {child.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        </div>

        {/* text-parchemin/50 (the brief's original value) composited over
            bg-foret measures ~3.90:1 for this 12px (text-xs) line, below the
            4.5:1 AA floor. text-parchemin/70 composites to ~6.06:1. */}
        <p className="mt-10 border-t border-parchemin/15 pt-6 text-xs text-parchemin/70">
          {`© ${new Date().getFullYear()} Compagnie d'Arc de Fontenay-sous-Bois`}
        </p>
      </div>
    </footer>
  )
}
