import Link from 'next/link'
import Image from 'next/image'
import { NAV_ITEMS } from '@/lib/nav'
import { MobileMenu } from './MobileMenu'

export function SiteHeader() {
  return (
    <header className="relative border-b border-foret/15 bg-parchemin">
      <div className="mx-auto flex max-w-6xl items-center gap-7 px-6 py-4">
        <Link href="/" className="mr-auto flex items-center gap-3">
          <Image src="/logo.png" alt="" width={40} height={40} priority />
          <span className="leading-tight">
            <span className="block font-serif text-base text-foret">
              Compagnie d&apos;Arc
            </span>
            {/* eyebrow-caps is small text (0.625rem); --laiton only clears
                3.23:1 on parchemin, below the 4.5:1 AA floor for small text.
                --foret reaches 10.57:1, so it is used here instead. See
                task-3-report.md and lib/contrast.ts. */}
            <span className="eyebrow-caps block text-foret">
              Fontenay-sous-Bois
            </span>
          </span>
        </Link>

        <nav aria-label="Navigation principale" className="hidden md:block">
          <ul className="flex items-center gap-6">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="label-caps border-b border-transparent pb-1 text-foret hover:border-laiton"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <MobileMenu />
      </div>
    </header>
  )
}
