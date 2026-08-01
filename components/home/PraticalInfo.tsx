import { SectionHeading } from '@/components/ui/SectionHeading'
import { Button } from '@/components/ui/Button'

export function PraticalInfo() {
  return (
    <section className="mb-20 rounded-sm bg-parchemin-2 p-8 md:p-12">
      <SectionHeading kicker="Nous trouver" title="Informations pratiques" />

      <div className="grid gap-8 md:grid-cols-3">
        <div>
          <h3 className="label-caps mb-2 text-foret">Où</h3>
          <p className="text-sm leading-relaxed text-secondaire">
            Compagnie d&apos;Arc de Fontenay-sous-Bois
            <br />
            41 rue du Clos d&apos;Orléans, 94120 Fontenay-sous-Bois
          </p>
        </div>

        <div>
          <h3 className="label-caps mb-2 text-foret">Quand</h3>
          <p className="text-sm leading-relaxed text-secondaire">
            {/* Deliberate placeholder: the club has not published its
                training hours anywhere reliable. The only schedule we have
                is reconstructed from an ambiguous Wix grid (see
                content/pages/pratiquer/entrainement.mdx, which carries its
                own "à confirmer" warning) — not confirmed enough to present
                here as fact. Kept italic and bracketed so it reads
                unmistakably as "to confirm," never as a real schedule. */}
            <span className="italic">[Créneaux d&apos;entraînement à confirmer avec le club.]</span>
          </p>
        </div>

        <div>
          <h3 className="label-caps mb-2 text-foret">Qui contacter</h3>
          <p className="mb-4 text-sm leading-relaxed text-secondaire">
            Une question sur l&apos;inscription ou l&apos;école de tir ?
            <br />
            Par téléphone (mobile) : 06 58 41 62 61
          </p>
          <Button href="/contacts" variant="solid">Nous écrire</Button>
        </div>
      </div>
    </section>
  )
}
