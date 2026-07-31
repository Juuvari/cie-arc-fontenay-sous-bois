import { Button } from '@/components/ui/Button'

// Lives at the root, not inside app/(public)/, even though route groups
// nominally support their own not-found.tsx. In this app the only caller of
// notFound() is app/(public)/[...slug]/page.tsx, and — verified against a
// clean production build with uncached paths — Next.js resolves that call to
// this root file, not to a would-be app/(public)/not-found.tsx. A route
// group adds no URL segment, and apparently no not-found boundary of its
// own either; a nested boundary only takes effect for named segments (e.g.
// app/blog/not-found.tsx under app/blog/[slug]/page.tsx). A copy placed in
// (public) would be dead code. So this page has no site header/footer (the
// root layout no longer renders any chrome) and stays self-contained.
export default function NotFound() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center px-6 py-16 text-center">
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
