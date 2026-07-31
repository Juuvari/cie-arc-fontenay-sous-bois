import { Button } from '@/components/ui/Button'

// Lives at the root, not inside app/(public)/, even though route groups
// nominally support their own not-found.tsx candidate file. In this app the
// only caller of notFound() is app/(public)/[...slug]/page.tsx; verified
// against a clean production build, Next.js uses this root file to supply
// the fallback UI rather than a would-be app/(public)/not-found.tsx (a
// route group adds no URL segment, and apparently no nested not-found
// boundary of its own the way a named segment like app/blog/ would).
//
// This file does NOT render SiteHeader/SiteFooter itself. Verified with a
// real browser (not curl, which misses content that arrives via the
// streamed RSC payload for a notFound() boundary): app/(public)/layout.tsx
// still wraps this fallback with the site header and footer, because the
// ancestor layout for the matched (public)/[...slug] route renders
// regardless of which file supplies the not-found content. Adding our own
// header/footer here produced a visible duplicate (two <header>s — confirm
// with `page.locator('header').waitFor(...)`, not raw HTML). So: this stays
// content-only, and gets the same chrome as every other public page.
export default function NotFound() {
  return (
    <div className="py-16 text-center">
      {/* eyebrow-caps is small text (0.625rem); --laiton only clears 3.23:1
          on parchemin, below the 4.5:1 AA floor for small text. --foret
          reaches 10.57:1, so it is used here instead. See task-3-report.md
          and lib/contrast.ts. */}
      <p className="eyebrow-caps mb-3 text-foret">Erreur 404</p>
      <h1 className="mb-4 text-4xl">Cette page n&apos;existe pas</h1>
      <p className="mx-auto mb-8 max-w-md text-secondaire">
        Le lien que vous avez suivi est peut-être ancien, ou la page a été déplacée.
      </p>
      <Button href="/" variant="solid">
        Retour à l&apos;accueil
      </Button>
    </div>
  )
}
