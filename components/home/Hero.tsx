import Image from 'next/image'
import Link from 'next/link'
import { Button } from '@/components/ui/Button'

export function Hero() {
  return (
    <section className="relative -mx-6 mb-20 overflow-hidden md:rounded-sm">
      {/* Decorative: the adjacent copy carries all the meaning this image
          conveys, so an empty alt is correct per WCAG (image is not
          informative on its own). */}
      <Image src="/hero.jpg" alt="" width={1960} height={972} priority
        className="h-[420px] w-full object-cover" />

      {/* The right-hand stop is darkened from the plan's /30 to /50: sampled
          against the actual public/hero.jpg pixels, the eyebrow and body
          text can fall as low as ~3.98:1 at /30 on narrow-desktop widths
          (~600-700px, where px-8 still applies but the text column isn't
          yet narrow enough to wrap short of the low-opacity zone). At /50,
          `node scripts/hero-contrast.mjs` measures a worst case of 4.70:1
          (eyebrow text, ~414px viewport) across 320-1920px — it clears the
          4.5:1 AA floor, but the margin is thin, not "well above it." That
          script samples the real photo and the real gradient math; re-run
          it after changing hero copy, layout, or public/hero.jpg. See
          task-11-report.md for the full run output. */}
      <div className="absolute inset-0 bg-gradient-to-r from-nuit/95 via-nuit/80 to-nuit/50" />

      <div className="absolute inset-0 flex max-w-2xl flex-col justify-center px-8 md:px-14">
        <p className="eyebrow-caps mb-5 flex items-center gap-3 text-laiton-clair">
          Compagnie d&apos;Arc · Fontenay-sous-Bois
          <span className="h-px w-16 bg-laiton-clair/50" />
        </p>

        <h1 className="mb-5 text-4xl text-parchemin md:text-5xl">
          Tirer, c&apos;est d&apos;abord{' '}
          <em className="italic text-laiton-clair">appartenir.</em>
        </h1>

        <p className="mb-8 max-w-md leading-relaxed text-parchemin/75">
          Une compagnie d&apos;arc héritière de la chevalerie, ouverte à toutes et à
          tous — du premier tir à la compétition fédérale.
        </p>

        <div className="flex flex-wrap items-center gap-4">
          <Button href="/pratiquer/inscription" variant="outline">Nous rejoindre</Button>
          {/* Not Button's `ghost` variant: that variant is `text-secondaire`
              with a `hover:text-foret` state, both tuned for parchemin
              backgrounds — on this dark hero overlay they measure ~1.9:1,
              far under AA. `text-laiton-clair` is the same colour already
              verified against the composited dark background above. */}
          <Link
            href="/tradition-et-chevalerie"
            className="label-caps text-laiton-clair transition-colors hover:text-parchemin"
          >
            Découvrir la tradition →
          </Link>
        </div>
      </div>
    </section>
  )
}
