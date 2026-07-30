import { Button } from '@/components/ui/Button'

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
