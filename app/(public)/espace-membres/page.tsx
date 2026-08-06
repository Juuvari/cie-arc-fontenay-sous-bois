import Link from 'next/link'

export default function MembersHomePage() {
  return (
    <div className="mx-auto max-w-2xl py-8">
      <h1 className="mb-8 text-3xl">Espace membres</h1>

      <ul className="flex flex-col gap-4">
        <li>
          <Link
            href="/espace-membres/agenda"
            className="block rounded-sm border border-foret/20 p-5 hover:border-laiton"
          >
            <span className="label-caps block text-foret">Agenda</span>
            <span className="mt-1 block text-sm text-secondaire">
              Les concours, entraînements et rendez-vous de la compagnie.
            </span>
          </Link>
        </li>
        <li>
          <Link
            href="/espace-membres/annuaire"
            className="block rounded-sm border border-foret/20 p-5 hover:border-laiton"
          >
            <span className="label-caps block text-foret">Annuaire</span>
            <span className="mt-1 block text-sm text-secondaire">
              Les membres de la compagnie et leurs coordonnées partagées.
            </span>
          </Link>
        </li>
        <li>
          <Link
            href="/espace-membres/profil"
            className="block rounded-sm border border-foret/20 p-5 hover:border-laiton"
          >
            <span className="label-caps block text-foret">Mon profil</span>
            <span className="mt-1 block text-sm text-secondaire">
              Vos coordonnées et ce que les autres membres peuvent en voir.
            </span>
          </Link>
        </li>
      </ul>
    </div>
  )
}
