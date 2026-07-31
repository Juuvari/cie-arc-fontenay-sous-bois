import Link from 'next/link'
import { NAV_ITEMS } from '@/lib/nav'

export function SiteFooter() {
  return (
    <footer className="mt-20 bg-foret text-parchemin">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex flex-col gap-8 md:flex-row md:justify-between">
          <div>
            <p className="font-serif text-lg">Compagnie d&apos;Arc de Fontenay-sous-Bois</p>
            <p className="mt-2 text-sm text-parchemin/70">
              N° d&apos;affiliation FFTA : 08 94 260
              <br />
              N° de déclaration DDJS : 09404ET0097
            </p>
          </div>

          <nav aria-label="Navigation de pied de page">
            <ul className="flex flex-col gap-2">
              {NAV_ITEMS.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="label-caps text-parchemin/80 hover:text-laiton-clair">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        {/* text-parchemin/50 (the brief's original value) composited over
            bg-foret measures ~3.90:1 for this 12px (text-xs) line, below the
            4.5:1 AA floor. text-parchemin/70 composites to ~6.06:1. See
            task-3-report.md for the full arithmetic. */}
        <p className="mt-10 border-t border-parchemin/15 pt-6 text-xs text-parchemin/70">
          {`© ${new Date().getFullYear()} Compagnie d'Arc de Fontenay-sous-Bois`}
        </p>
      </div>
    </footer>
  )
}
