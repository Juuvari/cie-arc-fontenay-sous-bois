import Link from 'next/link'
import { listContentPages } from '@/lib/content'
import { getSectionNav } from '@/lib/section-nav'

/**
 * Sub-navigation for the section a page belongs to, letting visitors move
 * between sibling pages without going back through the hub. Server
 * component, plain links — no client-side interaction is needed since
 * this never opens/closes or hides anything.
 */
export async function SectionSubNav({ slug }: { slug: string[] }) {
  const pages = await listContentPages()
  const items = getSectionNav(pages, slug)

  if (items.length === 0) return null

  return (
    <nav aria-label="Pages de la section" className="mb-10 border-b border-foret/15 pb-4">
      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.current ? 'page' : undefined}
              className={`label-caps border-b pb-1 text-foret hover:border-laiton ${
                item.current ? 'border-laiton' : 'border-transparent'
              }`}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
