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
            Gymnase et jeu d&apos;arc, Fontenay-sous-Bois.
            <br />
            {/* Deliberate placeholder: the club has not yet supplied the
                exact address. Kept italic and bracketed so it reads
                unmistakably as "to confirm," never as a real address.
                Task 13 replaces this once the club supplies the fact. */}
            <span className="italic">[Adresse exacte à confirmer avec le club.]</span>
          </p>
        </div>

        <div>
          <h3 className="label-caps mb-2 text-foret">Quand</h3>
          <p className="text-sm leading-relaxed text-secondaire">
            {/* Deliberate placeholder — see comment above. */}
            <span className="italic">[Créneaux d&apos;entraînement à confirmer avec le club.]</span>
          </p>
        </div>

        <div>
          <h3 className="label-caps mb-2 text-foret">Qui contacter</h3>
          <p className="mb-4 text-sm leading-relaxed text-secondaire">
            Une question sur l&apos;inscription ou l&apos;école de tir ?
          </p>
          <Button href="/contacts" variant="solid">Nous écrire</Button>
        </div>
      </div>
    </section>
  )
}
