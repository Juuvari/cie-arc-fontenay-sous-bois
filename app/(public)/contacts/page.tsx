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
      <SectionHeading kicker="Nous écrire" title="Contact" level={1} />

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
            <a
              href="tel:+33658416261"
              className="text-foret underline decoration-laiton underline-offset-2 hover:text-sauge"
            >
              06 58 41 62 61
            </a>{' '}
            (mobile)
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
