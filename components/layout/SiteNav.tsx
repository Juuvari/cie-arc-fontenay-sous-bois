'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { NAV_ITEMS, isItemActive } from '@/lib/nav'
import { AccountControl } from './AccountControl'

// Kept as its own small client component rather than making SiteHeader (or
// MobileMenu's parent) a client component wholesale — usePathname is the
// only reason this needs to run on the client, so it's isolated to the
// smallest boundary that needs it.
export function SiteNav() {
  const pathname = usePathname()

  return (
    <nav aria-label="Navigation principale" className="hidden md:block">
      <ul className="flex items-center gap-6">
        {NAV_ITEMS.map((item) => {
          const active = isItemActive(pathname, item)
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`label-caps border-b pb-1 text-foret hover:border-laiton ${
                  active ? 'border-laiton' : 'border-transparent'
                }`}
              >
                {item.label}
              </Link>
            </li>
          )
        })}
        <li>
          <AccountControl />
        </li>
      </ul>
    </nav>
  )
}
