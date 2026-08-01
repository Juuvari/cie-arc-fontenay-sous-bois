import Link from 'next/link'
import type { ReactNode } from 'react'

type Variant = 'outline' | 'solid' | 'ghost'

const VARIANTS: Record<Variant, string> = {
  // Hover text uses a dedicated dark value instead of `text-nuit`: at
  // label-caps size (0.625rem, small text) `--nuit` on `--laiton` measures
  // 4.39:1, below the 4.5:1 AA floor. #111F17 measures 4.67:1. See
  // tests/unit/contrast.test.ts and task-2-report.md.
  outline:
    'border border-laiton text-laiton-clair hover:bg-laiton hover:text-[#111F17]',
  solid:
    'border border-foret bg-foret text-parchemin hover:bg-nuit hover:border-nuit',
  // Parchemin-ground only, like `solid` — text-secondaire and its
  // hover:text-foret are both tuned for a light background. On a dark
  // ground (e.g. an image overlay) this measures ~1.9:1, far under AA.
  // Task 11's Hero used a dedicated dark-ground link instead of reaching
  // for this variant there; see components/home/Hero.tsx.
  ghost:
    'border border-transparent text-secondaire hover:text-foret',
}

export function Button({
  variant = 'outline',
  href,
  children,
}: {
  variant?: Variant
  href: string
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      className={`label-caps inline-block rounded-sm px-6 py-3 font-semibold transition-colors ${VARIANTS[variant]}`}
    >
      {children}
    </Link>
  )
}
