import { SectionHeading } from '@/components/ui/SectionHeading'
import { ContactForm } from '@/components/contact/ContactForm'

export const metadata = {
  title: 'Contact',
  description:
    "Écrivez à la Compagnie d'Arc de Fontenay-sous-Bois pour une inscription, un essai ou toute question.",
}

export default function ContactsPage() {
  return (
    <>
      <SectionHeading kicker="Nous écrire" title="Contact" />

      <div className="mb-10 grid gap-8 md:grid-cols-2">
        <div>
          <h3 className="label-caps mb-2 text-foret">Adresse</h3>
          <p className="text-sm leading-relaxed text-secondaire">
            Compagnie d&apos;Arc de Fontenay-sous-Bois
            <br />
            41 rue du Clos d&apos;Orléans
            <br />
            94120 Fontenay-sous-Bois
          </p>
        </div>

        <div>
          <h3 className="label-caps mb-2 text-foret">Téléphone</h3>
          <p className="text-sm leading-relaxed text-secondaire">
            {/* Deliberate placeholder: the club has not yet supplied a
                contact phone number. Kept italic and bracketed so it reads
                unmistakably as "to confirm," never as a real number, as
                established in components/home/PraticalInfo.tsx. */}
            <span className="italic">[Téléphone à confirmer avec le club.]</span>
          </p>

          <h3 className="label-caps mb-2 mt-4 text-foret">Lieu d&apos;entraînement</h3>
          <p className="text-sm leading-relaxed text-secondaire">
            Gymnase Joliot-Curie
            <br />
            Avenue Rabelais, 94120 Fontenay-sous-Bois
          </p>
        </div>
      </div>

      <ContactForm />
    </>
  )
}
