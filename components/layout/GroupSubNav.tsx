'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { VIE_ITEMS, isActive } from '@/lib/nav'

/**
 * Sub-navigation for the three pages grouped under "Vie de la compagnie".
 *
 * Deliberately not SectionSubNav: that one derives its items from the MDX
 * content tree via listContentPages, and these three are app routes with no
 * MDX behind them. The markup and classes are copied so the two are
 * visually identical — a visitor should not be able to tell that one group
 * is content-driven and the other is not.
 *
 * A client component for the same reason SiteNav is one: a layout receives
 * no pathname, and the active item cannot be derived without it. Nothing
 * else lives inside this boundary.
 */
export function GroupSubNav() {
  const pathname = usePathname()

  return (
    <nav aria-label="Vie de la compagnie" className="mb-10 border-b border-foret/15 pb-4">
      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        {VIE_ITEMS.map((item) => {
          const current = isActive(pathname, item.href)
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={current ? 'page' : undefined}
                className={`label-caps border-b pb-1 text-foret hover:border-laiton ${
                  current ? 'border-laiton' : 'border-transparent'
                }`}
              >
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
