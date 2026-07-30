import Link from 'next/link'
import type { ReactNode } from 'react'

type Variant = 'outline' | 'solid' | 'ghost'

const VARIANTS: Record<Variant, string> = {
  outline:
    'border border-laiton text-laiton-clair hover:bg-laiton hover:text-nuit',
  solid:
    'border border-foret bg-foret text-parchemin hover:bg-nuit hover:border-nuit',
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
