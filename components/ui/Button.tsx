import Link from 'next/link'
import type { ReactNode } from 'react'

type Variant = 'outline' | 'solid' | 'ghost' | 'outline-parchemin'

const VARIANTS: Record<Variant, string> = {
  // Hover text uses a dedicated dark value instead of `text-nuit`: at
  // label-caps size (0.625rem, small text) `--nuit` on `--laiton` measures
  // 4.39:1, below the 4.5:1 AA floor. #111F17 measures 4.67:1.
  // See tests/unit/contrast.test.ts.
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
  // `outline` for a parchment ground. Same brass border and same hover
  // pair, but a --foret label: --laiton-clair measures 1.71:1 on parchment
  // and --laiton 3.23:1, both under the 4.5:1 small-text floor, while
  // --foret reaches 10.57:1. The border itself only needs 3:1, which
  // --laiton clears, so the button still reads as brass-edged.
  'outline-parchemin':
    'border border-laiton text-foret hover:bg-laiton hover:text-[#111F17]',
}

const SHAPE = 'label-caps inline-block rounded-sm px-6 py-3 font-semibold transition-colors'

/**
 * The class string for a button's appearance, without committing to an
 * element. Exported because the header's account control needs a <button>
 * that looks identical to these <Link>s.
 */
export function buttonClasses(variant: Variant): string {
  return `${SHAPE} ${VARIANTS[variant]}`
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
    <Link href={href} className={buttonClasses(variant)}>
      {children}
    </Link>
  )
}
